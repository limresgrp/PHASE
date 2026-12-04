"""Comparative reports aggregate existing masked Hamiltonian terms, never fit models."""
from datetime import datetime, timezone
import csv
import hashlib
import itertools
import inspect
import io
import json
from pathlib import Path
import tempfile
import uuid
import zipfile

import numpy as np

from phase.analysis.experimental_benchmark import (clean_json, load_benchmark_models, _read_sample,
                                                  term_values, percentiles)
from phase.analysis.structural_support import compute_support_mask, aggregate_supported
from phase.common.residue_selections import selected_residue_indices_from_setup
from phase.potts.hotspots import contrast_models, is_full_model
from phase.potts.masking import observed_labels
from phase.services.project_store import _write_json
from phase.potts.comparative_interpretation import contribution_stats, identity_snapshot

ANALYSIS_TYPE = 'comparative_structural_report'
SCHEMA_VERSION = 1
CAVEAT = ('PHASE contributions are model-score decomposition terms, not calibrated free energies. '
          'They do not establish causal mechanisms or infer biological activation.')


def report_directory(store, project_id, system_id, cluster_id, analysis_id):
    return cluster_directory(store, project_id, system_id, cluster_id) / 'analyses' / ANALYSIS_TYPE / str(uuid.UUID(analysis_id))


def report_drilldown(directory, state_a_id, state_b_id, selection_id, *, interpretation=None):
    """Read persisted terms and frozen scoring masks, never infer pair-specific support."""
    directory = Path(directory)
    with np.load(directory / 'analysis.npz', allow_pickle=False) as archive:
        data = interpretation[1] if interpretation else archive
        states = data['state_ids'].tolist()
        selections = data['selection_ids'].tolist()
        if state_a_id not in states or state_b_id not in states or state_a_id == state_b_id:
            raise ValueError('Choose two distinct states included in this report.')
        if selection_id != '_global' and selection_id not in selections:
            raise ValueError('Choose a selection included in this report.')
        a, b = states.index(state_a_id), states.index(state_b_id)
        terms = data['term_contributions'][[a, b]]
        keys, edges = data['residue_keys'].tolist(), data['edges'].tolist()
        common = data['common_support'].astype(bool)
        selected = (np.ones(terms.shape[1], bool) if selection_id == '_global' else
                    data['selection_term_masks'][selections.index(selection_id)].astype(bool))
        mode = str(data['support_mode']) if 'support_mode' in data else 'common_support'
        scoring = data['scoring_support'][[a, b]] if 'scoring_support' in data else np.broadcast_to(common, terms.shape)
        masks = scoring & selected
        totals = aggregate_supported(terms, masks)
        node_totals = aggregate_supported(terms[:, :len(keys)], masks[:, :len(keys)])
        edge_totals = aggregate_supported(terms[:, len(keys):], masks[:, len(keys):])
    identities = interpretation[2] if interpretation else {}
    source_identities = {r['key']: r for r in identities.get(state_a_id, [])}
    destination_identities = {r['key']: r for r in identities.get(state_b_id, [])}
    mutated_keys = set(interpretation[0].get('identity_qc', {}).get('mutated_keys', [])) if interpretation else set()
    def identity(key):
        return {'first': source_identities.get(key), 'second': destination_identities.get(key)}
    def label(key):
        name = (source_identities.get(key) or destination_identities.get(key) or {}).get('reference_name')
        if name:
            return f'{name}_{key.split("_")[1]}'
        parts = key.split('_')
        return f'{parts[2]}_{parts[1]}' if len(parts) == 3 and parts[0] == 'res' else key
    nodes, interactions = [], []
    for index in np.flatnonzero(selected):
        supported = bool(masks[:, index].all())
        source, destination = terms[:, index]
        row = dict(index=int(index if index < len(keys) else index - len(keys)),
                   source=source, destination=destination,
                   delta=destination - source if supported else np.nan,
                   common_support=bool(common[index]), included=supported, source_observed=bool(np.isfinite(source)),
                   destination_observed=bool(np.isfinite(destination)))
        if index < len(keys):
            nodes.append({**row, 'key': keys[index], 'label': label(keys[index]), 'identity': identity(keys[index])})
        else:
            r, s = edges[index - len(keys)]
            interactions.append({**row, 'keys': [keys[r], keys[s]],
                                 'label': f'{label(keys[r])} - {label(keys[s])}',
                                 'identities': [identity(keys[r]), identity(keys[s])]})
    def difference(values):
        return float(values[1] - values[0]) if np.isfinite(values).all() else None
    for row in nodes + interactions:
        affected = any(key in mutated_keys for key in row.get('keys', [row.get('key')]))
        row['sequence_excluded'] = bool(affected and interpretation and interpretation[0]['mutation_policy'] == 'exclude')
    paired = masks.all(axis=0)
    # Raw partial totals can change due to observations present on only one side.
    # Account for those explicitly, without fabricating a local observed zero.
    source_only = float(terms[0, masks[0] & ~masks[1]].sum())
    destination_only = float(terms[1, masks[1] & ~masks[0]].sum())
    return clean_json(dict(state_a_id=state_a_id, state_b_id=state_b_id, selection_id=selection_id,
        residue_keys=keys, edges=edges, nodes=nodes, interactions=interactions,
        node_delta=difference(node_totals), edge_delta=difference(edge_totals),
        selection_delta=difference(totals), source_total=totals[0], destination_total=totals[1],
        paired_delta=float((terms[1, paired] - terms[0, paired]).sum()) if paired.any() else None,
        source_only_total=source_only, destination_only_total=destination_only,
        unmatched_delta=destination_only - source_only,
        mutation_policy=interpretation[0].get('mutation_policy') if interpretation else 'include',
        support_mode=mode, difference_definition='destination - source', caveat=CAVEAT,
        balance=contribution_stats(terms[1, paired] - terms[0, paired])))


def export_report(directory, destination, *, state_a_id=None, state_b_id=None, selection_id=None, interpretation=None):
    """ZIP the stable report and optionally a focused pair/region decomposition."""
    directory = Path(directory)
    focus = (state_a_id, state_b_id, selection_id)
    if any(v is not None for v in focus) and not all(v is not None for v in focus):
        raise ValueError('Provide both states and a selection for a focused export.')
    detail = report_drilldown(directory, *focus, interpretation=interpretation) if all(v is not None for v in focus) else None
    # Explicit allowlist: never include unrelated files, host paths or symlink targets.
    names = ['analysis.npz', 'analysis_metadata.json', 'report_summary.json',
             'selected_states.json', 'selected_selections.json', 'global_scores.csv',
             'pairwise_global_differences.csv', 'selection_scores.csv',
             'pairwise_selection_differences.csv', 'selection_contributions.csv',
             'coverage.csv', 'selection_overlap.csv', 'residue_identities.json']
    if not (directory / 'report_summary.json').is_file():
        raise FileNotFoundError('Report not found.')
    with zipfile.ZipFile(destination, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for name in names:
            path = directory / name
            if path.is_file() and not path.is_symlink():
                archive.write(path, name)
        if detail:
            archive.writestr('focused_decomposition.json', json.dumps(detail, indent=2))
            for name, rows in [('residue_contributions.csv', detail['nodes']),
                               ('edge_contributions.csv', detail['interactions'])]:
                output = io.StringIO()
                fields = ['index', 'label', 'source', 'destination', 'delta',
                          'common_support', 'included', 'source_observed', 'destination_observed',
                          'sequence_excluded', 'identity', 'identities']
                writer = csv.DictWriter(output, fieldnames=fields, extrasaction='ignore')
                writer.writeheader()
                for row in rows:
                    writer.writerow({**row, **{k: json.dumps(row[k]) for k in ('identity', 'identities') if k in row}})
                archive.writestr(name, output.getvalue())
        if interpretation:
            archive.writestr('display_projection.json', json.dumps(interpretation[0], indent=2))
            archive.writestr('display_residue_identities.json', json.dumps(interpretation[2], indent=2))
            projected = io.BytesIO()
            np.savez_compressed(projected, **interpretation[1])
            archive.writestr('display_projection.npz', projected.getvalue())
        archive.writestr('README.txt', CAVEAT + '\nScores: E(A) - E(B). Changes: destination - source.\n'
            'Positive changes point toward model B; negative toward A. Missing terms are not zero.\n'
            'Common support, when selected, is fixed across all report states. Raw support is per-state observed terms.\n'
            'Raw unmatched coverage contributions are reported separately, never as observed local zeros.\n'
            'Overlapping selections are not additive. Focused CSVs, if present, identify their pair and region in focused_decomposition.json.\n')
        if interpretation:
            archive.writestr('DISPLAY_PROJECTION_README.txt',
                'Root report_summary.json / analysis.npz / CSVs are the original stored analysis.\n'
                'display_projection.json / .npz describe the current display and its mutation policy.\n'
                'Focused exports use that display policy. Identity annotations are in display_residue_identities.json.\n')
    return Path(destination)


def _digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def _state_metadata(state):
    alignment = getattr(state, 'reference_alignment', None) or {}
    # Do not ship the full per-atom/residue correspondence to the setup table.
    return {key: alignment[key] for key in ('provenance', 'pdb_id', 'target_chain_id', 'identity', 'coverage', 'warnings') if key in alignment}


def cluster_directory(store, project, system, cluster):
    entry = store.get_cluster_entry(project, system, cluster)
    path = store.resolve_path(project, system, entry['path'])
    return path if path.is_dir() else path.parent


def load_selections(directory, ids, keys):
    if not ids or len(set(ids)) != len(ids):
        raise ValueError('Select one or more distinct saved residue selections.')
    selections = []
    root = (directory / 'ui_setups').resolve()
    for identifier in ids:
        path = (root / f'{identifier}.json').resolve()
        if path.parent != root:
            raise ValueError('Invalid selection identifier.')
        setup = json.loads(path.read_text())
        if not isinstance(setup, dict):
            raise ValueError('Invalid saved selection.')
        if setup.get('setup_type') != 'residue_selection':
            raise ValueError('Choose saved residue selections from this cluster.')
        payload = setup.get('payload') or {}
        if not isinstance(payload, dict):
            raise ValueError('Invalid saved selection payload.')
        if not payload.get('blocks'):
            payload = {**payload, 'blocks': [{'residue_indices': payload.get('selected_residue_indices', [])}]}
        indices = sorted(selected_residue_indices_from_setup(payload, keys))
        if not indices:
            raise ValueError(f"Selection {setup.get('name') or identifier} matches no canonical residues.")
        selections.append({'selection_id': identifier, 'name': setup.get('name') or identifier,
                           'residue_indices': indices, 'residue_keys': [keys[i] for i in indices],
                           'snapshot': setup, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()})
    return selections


def aggregate_report(terms, residue_keys, edges, states, selections, *, include_edges=True, declared_partition=False,
                     support_mode='common_support', term_mode='both'):
    """Aggregate frozen raw/common support; differences are destination minus source."""
    terms = np.asarray(terms, dtype=float)
    edges = np.asarray(edges, dtype=int).reshape(-1, 2)
    n = len(residue_keys)
    if len(states) < 2 or len({s['state_id'] for s in states}) != len(states):
        raise ValueError('Select at least two distinct states.')
    if terms.shape != (len(states), n + len(edges)) or np.isinf(terms).any():
        raise ValueError('Invalid masked decomposition shape or values.')
    if term_mode not in ('both', 'nodes', 'edges'):
        raise ValueError('Choose both, nodes or edges terms.')
    if not include_edges:
        term_mode = 'nodes'
    support = compute_support_mask(terms, edges, n, support_mode)
    # Even legacy decompositions cannot turn edges with missing endpoints into observations.
    observed = np.c_[support.node_observed, support.edge_observed]
    terms = np.where(observed, terms, np.nan)
    enabled = np.r_[np.full(n, term_mode != 'edges'), np.full(len(edges), term_mode != 'nodes')]
    common = np.r_[support.common_nodes, support.common_edges] & enabled
    effective = support.term_mask & enabled
    masks = []
    for selection in selections:
        nodes = np.zeros(n, bool)
        indices = selection['residue_indices']
        if not indices or any(i < 0 or i >= n for i in indices):
            raise ValueError('A selection has no valid canonical residues.')
        nodes[indices] = True
        edge_mask = nodes[edges].any(axis=1)
        masks.append(np.r_[nodes, edge_mask] & enabled)
    if not masks:
        raise ValueError('Select at least one residue selection.')
    masks = np.asarray(masks)
    multiplicity = masks.sum(axis=0)
    overlap = bool((multiplicity > 1).any())
    exhaustive = bool(np.all(multiplicity[enabled] == 1))
    if declared_partition and (overlap or not exhaustive):
        raise ValueError('Declared partition must cover every enabled node/edge exactly once.')
    global_scores = aggregate_supported(terms, effective)
    node_scores = aggregate_supported(terms[:, :n], effective[:, :n])
    edge_scores = aggregate_supported(terms[:, n:], effective[:, n:])
    raw_mask = observed & enabled
    raw_scores = aggregate_supported(terms, raw_mask)
    selection_scores = np.column_stack([aggregate_supported(terms, mask & effective) for mask in masks])
    ranks = percentiles(global_scores)
    global_delta = global_scores[None, :] - global_scores[:, None]
    selection_delta = selection_scores[None, :, :] - selection_scores[:, None, :]
    coverage = []
    for sid, state in enumerate(states):
        for index, mask in [(-1, enabled)] + list(enumerate(masks)):
            obs = observed[sid] & mask
            nt, et = int(mask[:n].sum()), int(mask[n:].sum())
            nc, ec = int(obs[:n].sum()), int(obs[n:].sum())
            coverage.append({'state_id': state['state_id'], 'selection_id': selections[index]['selection_id'] if index >= 0 else '_global',
                             'observed_nodes': nc, 'observed_edges': ec, 'total_nodes': nt, 'total_edges': et,
                             'node_coverage': nc / nt if nt else None, 'edge_coverage': ec / et if et else None,
                             'common_nodes': int((mask & common)[:n].sum()), 'common_edges': int((mask & common)[n:].sum()),
                             'poor_support': bool((nt and nc / nt < .8) or (et and ec / et < .8))})
    overlaps = [{'selection_a': selections[i]['selection_id'], 'selection_b': selections[j]['selection_id'],
                 'shared_nodes': int((masks[i] & masks[j])[:n].sum()), 'shared_edges': int((masks[i] & masks[j])[n:].sum())}
                for i, j in itertools.combinations(range(len(selections)), 2)]
    pairs = []
    poor_states = {r['state_id'] for r in coverage if r['poor_support']}
    for i, j in itertools.combinations(range(len(states)), 2):
        delta = selection_delta[i, j]
        denominator = np.abs(delta[np.isfinite(delta)]).sum()
        order = sorted(range(len(selections)), key=lambda k: (-abs(delta[k]) if np.isfinite(delta[k]) else np.inf, k))
        rows = [{'selection_id': selections[k]['selection_id'], 'name': selections[k]['name'],
                 'delta': delta[k], 'absolute_change': abs(delta[k]), 'rank': rank + 1,
                 'share_absolute_selected_change': abs(delta[k]) / denominator if np.isfinite(delta[k]) and denominator > 0 else np.nan}
                for rank, k in enumerate(order)]
        positive = next((r for r in rows if np.isfinite(r['delta']) and r['delta'] > 0), None)
        negative = next((r for r in rows if np.isfinite(r['delta']) and r['delta'] < 0), None)
        value = global_delta[i, j]
        number = f'{value:+.6g}' if np.isfinite(value) else 'unavailable'
        explanation = f"{states[i]['name']} to {states[j]['name']}: global score change {number} (E(model A) - E(model B), destination minus source)."
        if positive:
            explanation += f" Largest positive selected-region change: {positive['name']} ({positive['delta']:+.6g}, toward model B)."
        if negative:
            explanation += f" Largest negative selected-region change: {negative['name']} ({negative['delta']:+.6g}, toward model A)."
        explanation += (' Selections overlap; these are not additive fractions of the global difference.' if overlap else
                        ' Selected terms form a complete partition.' if exhaustive else ' Selections do not exhaust the global score.')
        if states[i]['state_id'] in poor_states or states[j]['state_id'] in poor_states:
            explanation += ' Warning: some selections have poor observed coverage; inspect QC.'
        if any(not np.isfinite(r['delta']) for r in rows):
            explanation += ' Some regions have no scoring support; their change is unavailable, not zero.'
        if support_mode == 'raw':
            explanation += ' Raw observed supports can differ between states; changes may reflect coverage, not just conformation.'
        pairs.append({'state_a_id': states[i]['state_id'], 'state_b_id': states[j]['state_id'], 'i': i, 'j': j,
                      'global_delta': value, 'selections': rows, 'explanation': explanation})
    selected = [{**s, 'node_count': int(masks[k, :n].sum()), 'edge_count': int(masks[k, n:].sum())} for k, s in enumerate(selections)]
    report = {'schema_version': SCHEMA_VERSION, 'caveat': CAVEAT, 'score_definition': 'E(model A) - E(model B)',
              'difference_definition': 'score(destination state) - score(source state)',
              **support.metadata([s['state_id'] for s in states]), 'term_mode': term_mode,
              'edge_policy': 'incident: either selected endpoint; each edge counted once within a selection',
              'orientation': 'positive change toward model B; negative toward model A; not a biological-state classification',
              'states': states, 'selections': selected, 'global_scores': global_scores, 'global_ranks': ranks,
              'global_delta': global_delta, 'selection_scores': selection_scores, 'pairs': pairs,
              'node_scores': node_scores, 'edge_scores': edge_scores, 'raw_scores': raw_scores,
              'raw_node_scores': aggregate_supported(terms[:, :n], raw_mask[:, :n]),
              'raw_edge_scores': aggregate_supported(terms[:, n:], raw_mask[:, n:]),
              'coverage': coverage, 'selection_overlap': overlaps, 'overlap': overlap, 'exhaustive_partition': exhaustive,
              'declared_partition': bool(declared_partition),
              'share_label': 'Share of absolute selected-set change (not a fraction of global score change)',
              'common_nodes': int(common[:n].sum()), 'common_edges': int(common[n:].sum()),
              'warnings': (["Selections overlap in nodes and/or incident edges."] if overlap else []) +
                          (["No globally common supported terms; global scores are unavailable."] if support_mode == 'common_support' and not common.any() else []) +
                          (["Raw scores use different observed supports and are not coverage-corrected full-structure energies."] if support_mode == 'raw' else [])}
    arrays = dict(term_contributions=terms, common_support=common, selection_term_masks=masks,
                  support_node_mask=support.node_mask, support_edge_mask=support.edge_mask,
                  scoring_support=effective, support_mode=np.array(support_mode),
                  node_observed=support.node_observed, edge_observed=support.edge_observed,
                  node_scores=node_scores, edge_scores=edge_scores, raw_scores=raw_scores,
                  global_scores=global_scores, global_ranks=ranks, global_delta=global_delta,
                  selection_scores=selection_scores, selection_delta=selection_delta, edges=edges,
                  residue_keys=np.asarray(residue_keys, str), state_ids=np.asarray([s['state_id'] for s in states], str),
                  selection_ids=np.asarray([s['selection_id'] for s in selections], str))
    return clean_json(report), arrays


def report_context(store, project, system_id, cluster):
    system = store.get_system(project, system_id)
    directory = cluster_directory(store, project, system_id, cluster)
    with np.load(directory / 'cluster.npz', allow_pickle=False) as data:
        keys = data['residue_keys'].astype(str).tolist()
    selections = []
    for path in sorted((directory / 'ui_setups').glob('*.json')):
        try:
            setup = json.loads(path.read_text())
            if isinstance(setup, dict) and setup.get('setup_type') == 'residue_selection':
                selections.extend(load_selections(directory, [path.stem], keys))
        except (ValueError, OSError):
            continue
    return {'models': [{'model_id': m['model_id'], 'name': m.get('name') or m['model_id']}
                       for m in store.list_potts_models(project, system_id, cluster) if is_full_model(m)],
            'selections': selections,
            'states': [{'state_id': sid, 'name': s.name, 'pdb': s.pdb_file, 'n_frames': s.n_frames,
                        'descriptor_ready': bool(s.descriptor_file), 'mapping_ready': bool(set(s.residue_mapping) & set(keys)),
                        'coverage': len(set(s.residue_mapping) & set(keys)) / len(keys) if keys else None,
                        'description': getattr(s, 'description', ''),
                        'metadata': _state_metadata(s)}
                       for sid, s in sorted(system.states.items(), key=lambda item: item[1].name.casefold())]}


def _benchmark_terms(directory, model_provenance, state_id, sample_provenance, keys, edges, loaded):
    """Reuse only matching model/sample byte snapshots on exactly the same basis."""
    hashes = {m['model_id']: m['sha256'] for m in model_provenance}
    wanted = [m['model_id'] for m in model_provenance]
    for path in sorted((directory / 'analyses' / 'experimental_structure_benchmark').glob('*/analysis_metadata.json')):
        try:
            raw = path.read_text()
            meta = json.loads(raw)
            if any(next((m.get('sha256') for m in meta['models'] if m['model_id'] == mid), None) != hashes[mid] for mid in wanted):
                continue
            if not any(s['sample_id'] == sample_provenance['sample_id'] and s['sha256'] == sample_provenance['sha256'] for s in meta['samples']):
                continue
            if meta['parameters']['state_samples'].get(state_id) != sample_provenance['sample_id']:
                continue
            axis = next((i for i, c in enumerate(meta['parameters']['contrasts'])
                         if [c['model_a_id'], c['model_b_id']] in [wanted, wanted[::-1]]), None)
            if axis is None:
                continue
            token = (str(path), hashlib.sha256(raw.encode()).hexdigest())
            if token not in loaded:
                with np.load(path.parent / 'analysis.npz', allow_pickle=False) as data:
                    if data['residue_keys'].astype(str).tolist() != keys:
                        continue
                    source_edges = {tuple(e): i for i, e in enumerate(data['edges'].tolist())}
                    columns = list(range(len(keys))) + [len(keys) + source_edges[tuple(e)] for e in edges]
                    # Load each matching benchmark tensor once per report, not once per state.
                    loaded[token] = (data['state_ids'].astype(str).tolist(), data['term_contributions'][axis][:, columns])
            source_states, values = loaded[token]
            c = meta['parameters']['contrasts'][axis]
            return values[source_states.index(state_id)] * (1 if c['model_a_id'] == wanted[0] else -1), str(path.parent.name)
        except (OSError, ValueError, KeyError, TypeError, StopIteration):
            continue
    return None, None


def build_comparative_report(project_id, system_id, cluster_id, *, store, state_ids, axis, selection_ids,
                             include_edges=True, declared_partition=False, support_mode='common_support', term_mode='both', score_mode=None,
                             state_samples=None, assign_missing=True, progress_callback=None):
    support_mode = score_mode if score_mode is not None else support_mode
    if support_mode not in ('common_support', 'raw'):
        raise ValueError('Choose common_support or raw support.')
    system = store.get_system(project_id, system_id)
    if len(state_ids) < 2 or len(set(state_ids)) != len(state_ids) or not set(state_ids) <= set(system.states):
        raise ValueError('Select at least two distinct states belonging to this system.')
    if axis.get('model_a_id') == axis.get('model_b_id') or not axis.get('model_a_id') or not axis.get('model_b_id'):
        raise ValueError('Choose two different full endpoint models.')
    directory = cluster_directory(store, project_id, system_id, cluster_id)
    with np.load(directory / 'cluster.npz', allow_pickle=False) as data:
        keys = data['residue_keys'].astype(str).tolist()
    selections = load_selections(directory, selection_ids, keys)
    models, provenance = load_benchmark_models(store, project_id, system_id, cluster_id, keys, [axis['model_a_id'], axis['model_b_id']])
    delta = contrast_models(models[axis['model_a_id']], models[axis['model_b_id']])
    from phase.potts.analysis_run import _compute_delta_energy_components
    scoring_hash = hashlib.sha256((''.join(inspect.getsource(f) for f in
                                  (term_values, _compute_delta_energy_components, contrast_models))).encode()).hexdigest()
    edges = np.asarray(delta.edges, dtype=int).reshape(-1, 2)
    samples = store.list_samples(project_id, system_id, cluster_id)
    dependencies, states, values = [], [], []
    loaded_benchmarks = {}
    def progress(message, current):
        if progress_callback:
            progress_callback(message, current, len(state_ids) + 3)
    progress('Resolving states and decomposition dependencies', 0)
    for i, sid in enumerate(state_ids):
        state = system.states[sid]
        progress(f'Resolving {state.name}: assignment and cached scoring', i)
        if state.n_frames != 1 or not state.pdb_file or not state.residue_mapping:
            raise ValueError(f'{state.name}: use a mapped PDB-only state with exactly one frame; build descriptors first.')
        mapping = state.residue_mapping
        if getattr(system, 'reference_pdb_file', None):
            from phase.workflows.reference_states import canonical_mapping
            mapping = canonical_mapping(store, system, state)
            if not mapping:
                raise ValueError(f'{state.name}: no usable canonical structural mapping.')
        if not set(mapping) & set(keys):
            raise ValueError(f'{state.name}: structural mapping does not match this cluster.')
        candidates = [s for s in samples if s.get('type') == 'md_eval' and s.get('state_id') == sid]
        explicit = (state_samples or {}).get(sid)
        if explicit:
            candidates = [s for s in candidates if s['sample_id'] == explicit]
        if not candidates and assign_missing and not explicit and state.descriptor_file:
            from phase.workflows.clustering import evaluate_state_with_models
            entry = evaluate_state_with_models(project_id, system_id, cluster_id, sid, store=store, workers=1,
                progress_callback=lambda message, percent: progress(f'{state.name}: {message}', i))
            store.save_sample_entry(project_id, system_id, cluster_id, entry['sample_id'], entry)
            candidates = [entry]
        if len(candidates) != 1:
            raise ValueError(f'{state.name}: select exactly one assigned MD sample for this state.')
        sample, sample_provenance = _read_sample(store, project_id, system_id, candidates[0])
        if sample.labels.ndim != 2 or len(sample.labels) != 1 or (sample.invalid_mask is not None and sample.invalid_mask.any()):
            raise ValueError(f'{state.name}: exactly one valid assigned frame is required.')
        if sample.frame_state_ids is not None and any(str(s) not in ('', sid) for s in sample.frame_state_ids):
            raise ValueError(f'{state.name}: assignment provenance belongs to another state.')
        observed_labels(sample.labels, delta.K_list())
        pdb = store.resolve_path(project_id, system_id, state.pdb_file)
        state_info = {'state_id': sid, 'name': state.name, 'pdb': state.pdb_file,
                      'pdb_sha256': hashlib.sha256(pdb.read_bytes()).hexdigest(), 'mapping_sha256': _digest(mapping),
                      'metadata': _state_metadata(state)}
        key = _digest({'version': SCHEMA_VERSION, 'cluster_id': cluster_id, 'residue_keys': keys, 'models': provenance,
                       'sample': sample_provenance, 'state': state_info,
                       'scoring_sha256': scoring_hash})
        cache = directory / 'comparative_decomposition_cache' / f'{key}.npz'
        source = 'cache'
        try:
            with np.load(cache, allow_pickle=False) as data:
                terms = np.asarray(data['terms'], dtype=np.float64)
            if terms.shape != (len(keys) + len(edges),) or np.isinf(terms).any():
                raise ValueError('Invalid cached decomposition.')
        except (OSError, ValueError, KeyError):
            terms, benchmark_id = _benchmark_terms(directory, provenance, sid, sample_provenance, keys, edges, loaded_benchmarks)
            source = f'benchmark:{benchmark_id}' if terms is not None else 'computed'
            if terms is None:
                terms = term_values(delta, sample.labels, delta.edges)[0]
            terms = np.asarray(terms).copy()
            mapped = np.array([key in mapping for key in keys])
            terms[:len(keys)][~mapped] = np.nan
            terms[len(keys):][~mapped[edges].all(axis=1)] = np.nan
            cache.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=cache.parent) as temporary:
                staged_cache = Path(temporary) / 'terms.npz'
                np.savez_compressed(staged_cache, terms=terms)
                staged_cache.replace(cache)
        dependencies.append({'state_id': sid, **sample_provenance, 'cache_key': key, 'source': source})
        states.append(state_info); values.append(terms)
        progress(f"{state.name}: {source}", i + 1)
    progress(f'Aggregating {support_mode} selections and pairwise changes', len(states) + 1)
    report, arrays = aggregate_report(values, keys, edges, states, selections, include_edges=include_edges, declared_partition=declared_partition, support_mode=support_mode, term_mode=term_mode)
    support_implementation_hash = hashlib.sha256(Path(inspect.getfile(compute_support_mask)).read_bytes() + inspect.getsource(aggregate_report).encode()).hexdigest()
    identifier = str(uuid.uuid4())
    metadata = {'analysis_id': identifier, 'analysis_type': ANALYSIS_TYPE, 'schema_version': SCHEMA_VERSION, 'support_schema_version': 2,
                'created_at': datetime.now(timezone.utc).isoformat(), 'name': axis.get('display_name') or f"{provenance[0]['name']} / {provenance[1]['name']}",
                'cluster_id': cluster_id, 'state_ids': state_ids, 'sample_ids': [d['sample_id'] for d in dependencies],
                'model_ids': list(models), 'models': provenance, 'axis': axis, 'dependencies': dependencies,
                'model_a_id': axis['model_a_id'], 'model_b_id': axis['model_b_id'],
                'score_definition': report['score_definition'], 'orientation': report['orientation'],
                **{k: report[k] for k in ('support_mode', 'support_scope', 'support_state_ids', 'common_node_count', 'common_edge_count', 'common_term_count', 'support_hash', 'term_mode')},
                'scoring_sha256': scoring_hash, 'support_implementation_sha256': support_implementation_hash, 'canonical_basis_sha256': _digest({'residue_keys': keys, 'edges': edges.tolist(), 'K_list': delta.K_list()}),
                'derived_configuration_sha256': _digest({'dependencies': [d['cache_key'] for d in dependencies],
                    'state_ids': state_ids, 'support_mode': support_mode, 'support_scope': report['support_scope'],
                    'support_hash': report['support_hash'], 'support_implementation_sha256': support_implementation_hash,
                    'term_mode': report['term_mode'], 'selections': selections, 'edge_policy': report['edge_policy']}),
                'edge_policy': report['edge_policy'],
                'selection_ids': selection_ids, 'parameters': {'support_mode': support_mode, 'term_mode': report['term_mode'], 'include_edges': report['term_mode'] != 'nodes', 'declared_partition': declared_partition}}
    report['metadata'] = metadata
    identities = identity_snapshot(store, project_id, system_id, states, keys)
    metadata['residue_identity_schema_version'] = 1
    metadata['residue_identity_sha256'] = _digest(identities)
    destination = directory / 'analyses' / ANALYSIS_TYPE / identifier
    destination.parent.mkdir(parents=True, exist_ok=True)
    progress('Writing report, tables and deterministic explanations', len(states) + 2)
    with tempfile.TemporaryDirectory(prefix='.comparative-report-', dir=directory) as temp:
        staging = Path(temp) / identifier; staging.mkdir()
        _write_json(staging / 'analysis_metadata.json', metadata)
        _write_json(staging / 'report_summary.json', report)
        _write_json(staging / 'selected_states.json', states)
        _write_json(staging / 'selected_selections.json', selections)
        _write_json(staging / 'residue_identities.json', identities)
        np.savez_compressed(staging / 'analysis.npz', **arrays)
        def table(name, rows):
            with (staging / name).open('w', newline='') as f:
                if rows:
                    writer = csv.DictWriter(f, fieldnames=list(rows[0])); writer.writeheader(); writer.writerows(clean_json(rows))
        table('global_scores.csv', [{'state_id': s['state_id'], **{key: report[key][i] for key in ('global_scores', 'global_ranks', 'node_scores', 'edge_scores', 'raw_scores', 'raw_node_scores', 'raw_edge_scores')}} for i, s in enumerate(states)])
        table('pairwise_global_differences.csv', [{k: p[k] for k in ('state_a_id', 'state_b_id', 'global_delta')} for p in report['pairs']])
        table('selection_scores.csv', [{'state_id': s['state_id'], 'selection_id': region['selection_id'], 'score': report['selection_scores'][i][k]} for i, s in enumerate(states) for k, region in enumerate(selections)])
        table('pairwise_selection_differences.csv', [{'state_a_id': p['state_a_id'], 'state_b_id': p['state_b_id'], **row} for p in report['pairs'] for row in p['selections']])
        table('selection_contributions.csv', [{'state_a_id': p['state_a_id'], 'state_b_id': p['state_b_id'], **row} for p in report['pairs'] for row in p['selections']])
        table('coverage.csv', report['coverage']); table('selection_overlap.csv', report['selection_overlap'])
        staging.replace(destination)
    progress('Complete', len(states) + 3)
    return metadata


def preview_report_support(store, project_id, system_id, cluster_id, state_ids, axis, term_mode='both'):
    """Preview observations without loading coupling tensors or computing energies."""
    if term_mode not in ('both', 'nodes', 'edges'):
        raise ValueError('Choose both, nodes or edges terms.')
    if len(state_ids) < 2 or len(set(state_ids)) != len(state_ids):
        raise ValueError('Select at least two distinct states.')
    system = store.get_system(project_id, system_id)
    directory = cluster_directory(store, project_id, system_id, cluster_id)
    with np.load(directory / 'cluster.npz', allow_pickle=False) as data:
        keys = data['residue_keys'].astype(str).tolist()
    models = {m['model_id']: m for m in store.list_potts_models(project_id, system_id, cluster_id) if is_full_model(m)}
    if axis['model_a_id'] == axis['model_b_id']:
        raise ValueError('Choose two different endpoint models.')
    edges, cardinalities = set(), None
    for mid in (axis['model_a_id'], axis['model_b_id']):
        if mid not in models:
            raise ValueError('Choose full endpoint models from this cluster.')
        with np.load(store.resolve_path(project_id, system_id, models[mid]['path']), allow_pickle=False) as data:
            k = data['K_list'].astype(int)
            if len(k) != len(keys) or (cardinalities is not None and not np.array_equal(k, cardinalities)):
                raise ValueError('Endpoint categorical bases differ.')
            cardinalities = k
            edges.update(tuple(map(int, e)) for e in data['edges'].reshape(-1, 2))
    edges = sorted(edges)
    samples = store.list_samples(project_id, system_id, cluster_id)
    rows, exact = [], True
    for sid in state_ids:
        state = system.states.get(sid)
        if state is None or state.n_frames != 1:
            raise ValueError('Choose mapped single-frame states.')
        mapping = state.residue_mapping
        if getattr(system, 'reference_pdb_file', None):
            from phase.workflows.reference_states import canonical_mapping
            mapping = canonical_mapping(store, system, state)
        observed = np.array([key in mapping for key in keys])
        candidates = [s for s in samples if s.get('type') == 'md_eval' and s.get('state_id') == sid]
        if len(candidates) == 1:
            sample, _ = _read_sample(store, project_id, system_id, candidates[0])
            if len(sample.labels) != 1:
                raise ValueError('Assignment must have exactly one frame.')
            _, assigned = observed_labels(sample.labels, cardinalities)
            observed &= assigned[0]
        else:
            exact = False
        rows.append(observed)
    observed = np.array(rows)
    interactions = observed[:, np.asarray(edges, int).reshape(-1, 2)].all(axis=2)
    dummy = np.where(np.c_[observed, interactions], 0., np.nan)
    support = compute_support_mask(dummy, edges, len(keys))
    return dict(common_nodes=int(support.common_nodes.sum()) if term_mode != 'edges' else 0,
                common_edges=int(support.common_edges.sum()) if term_mode != 'nodes' else 0,
                total_nodes=len(keys) if term_mode != 'edges' else 0,
                total_edges=len(edges) if term_mode != 'nodes' else 0,
                exact=exact, support_state_ids=state_ids,
                message='Assignment-based preview; final support is frozen when the report is built.' if exact else
                'Mapping-based upper bound for states without an unambiguous assignment; final support is resolved in the job.')
