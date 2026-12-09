"""Persisted decomposition inputs and atomic outputs for label candidate discovery."""
from datetime import datetime, timezone
import csv
import hashlib
import io
import json
from pathlib import Path
import tempfile
import uuid
import zipfile

import numpy as np

from phase.analysis.experimental_benchmark import clean_json
from phase.analysis.label_candidates import compute_candidates, cross_axis_candidates, DISCLAIMER
from phase.potts.comparative_report import cluster_directory, _digest
from phase.potts.comparative_interpretation import identity_snapshot
from phase.services.analysis_annotations import list_schemes, get_scheme
from phase.services.state_labels import resolve_pair
from phase.services.project_store import _write_json

ANALYSIS_TYPE = 'label_candidate_discovery'
SOURCE_TYPES = ('comparative_structural_report', 'experimental_structure_benchmark')


def source_directory(directory, kind, identifier):
    if kind not in SOURCE_TYPES:
        raise ValueError('Choose a persisted comparative report or experimental benchmark.')
    return directory / 'analyses' / kind / str(uuid.UUID(str(identifier)))


def context(store, project, system_id, cluster):
    system = store.get_system(project, system_id)
    directory = cluster_directory(store, project, system_id, cluster)
    sources = []
    for kind in SOURCE_TYPES:
        for path in (directory / 'analyses' / kind).glob('*/analysis_metadata.json'):
            try:
                uuid.UUID(path.parent.name)
                meta = json.loads(path.read_text())
                if not (path.parent / 'analysis.npz').is_file():
                    continue
                axes = [meta['axis']] if kind == SOURCE_TYPES[0] else meta['parameters']['contrasts']
                models = {m['model_id']: m.get('name', m['model_id']) for m in meta.get('models', [])}
                for index, axis in enumerate(axes):
                    a, b = axis['model_a_id'], axis['model_b_id']
                    sources.append(dict(analysis_type=kind, analysis_id=path.parent.name, axis_index=index,
                        name=f"{meta.get('name', kind)} · {models.get(a, a)} − {models.get(b, b)}",
                        model_a_id=a, model_b_id=b, state_ids=meta['state_ids'], created_at=meta.get('created_at')))
            except (OSError, ValueError, KeyError, TypeError):
                continue
    analyses = []
    for path in (directory / 'analyses' / ANALYSIS_TYPE).glob('*/analysis_metadata.json'):
        try:
            meta = json.loads(path.read_text())
            summary = path.parent / 'candidate_summary.json'
            comparisons = (json.loads(summary.read_text()).get('comparisons', []) if summary.is_file()
                           else meta.get('parameters', {}).get('comparisons', []))
            meta['comparisons'] = [{key: c.get(key) for key in
                ['comparison_id', 'target', 'reference', 'n_target', 'n_reference']} for c in comparisons]
            for i, comparison in enumerate(meta['comparisons']):
                comparison['comparison_id'] = comparison['comparison_id'] or f'comparison-{i}'
                comparison['reference'] = comparison['reference'] or 'All other labels'
            analyses.append(meta)
        except (OSError, ValueError):
            continue
    return dict(sources=sorted(sources, key=lambda r: (r['name'].casefold(), r['analysis_id'], r['axis_index'])),
                analyses=sorted(analyses, key=lambda r: r['created_at'], reverse=True),
                label_schemes=list_schemes(store, project, system_id),
                label_catalog=getattr(system, 'label_catalog', []),
                states=[dict(state_id=sid, name=state.name, labels=getattr(state, 'labels', [])) for sid, state in sorted(system.states.items(), key=lambda item: item[1].name.casefold())])


def load_features(store, project, system, cluster, sources, state_ids, support_mode, term_mode):
    if support_mode not in ('common_support', 'raw') or term_mode not in ('both', 'nodes', 'edges'):
        raise ValueError('Invalid support/term mode.')
    if not sources or len(sources) > 12 or len(set(state_ids)) != len(state_ids):
        raise ValueError('Choose distinct states and 1–12 persisted axes.')
    directory = cluster_directory(store, project, system, cluster)
    columns, features, provenance, axes, identities = [], [], [], [], {}
    seen, canonical = set(), None
    model_hashes, state_hashes = {}, {}
    for axis_number, request in enumerate(sources):
        path = source_directory(directory, request['analysis_type'], request['analysis_id'])
        meta = json.loads((path / 'analysis_metadata.json').read_text())
        index = int(request.get('axis_index', 0))
        source_axes = [meta['axis']] if request['analysis_type'] == SOURCE_TYPES[0] else meta['parameters']['contrasts']
        if index < 0 or index >= len(source_axes):
            raise ValueError('Source axis index is not available.')
        axis = source_axes[index]
        pair = tuple(sorted([axis['model_a_id'], axis['model_b_id']]))
        if pair in seen:
            raise ValueError('Do not repeat an axis or include its reversed duplicate.')
        seen.add(pair)
        for model in meta.get('models', []):
            mid, checksum = model['model_id'], model.get('sha256')
            if mid in pair and checksum:
                if mid in model_hashes and model_hashes[mid] != checksum:
                    raise ValueError('Source axes use different revisions of a shared model; rerun matching source analyses.')
                model_hashes[mid] = checksum
        source_bytes = (path / 'analysis.npz').read_bytes()
        with np.load(io.BytesIO(source_bytes), allow_pickle=False) as data:
            source_states = data['state_ids'].astype(str).tolist()
            if not set(state_ids) <= set(source_states):
                raise ValueError('Every selected state must exist in every selected source axis; run its benchmark first.')
            keys, edges = data['residue_keys'].astype(str).tolist(), data['edges']
            if canonical is not None and keys != canonical:
                raise ValueError('Sources have incompatible canonical residue bases.')
            canonical = keys
            values = data['term_contributions']
            values = values[index] if values.ndim == 3 else values
            if values.shape != (len(source_states), len(keys) + len(edges)):
                raise ValueError('Invalid persisted decomposition dimensions.')
            values = values[[source_states.index(state) for state in state_ids]].copy()
            # Preserve the source-wide intersection even when the requested state subset is smaller.
            common = data['common_support'].astype(bool)
            if common.ndim == 2:
                common = common[index]
            scoring = data['scoring_support'] if 'scoring_support' in data else None
            if 'node_observed' in data:
                observed = data['node_observed'].astype(bool)
                observed = observed[[source_states.index(state) for state in state_ids]]
                values[:, :len(keys)] = np.where(observed, values[:, :len(keys)], np.nan)
            node_valid = np.isfinite(values[:, :len(keys)])
            values[:, len(keys):] = np.where(node_valid[:, edges].all(axis=2), values[:, len(keys):], np.nan)
            if support_mode == 'common_support':
                eligible = common & np.isfinite(values).all(axis=0)
                if scoring is not None:
                    eligible &= scoring.astype(bool).all(axis=0)
            else:
                eligible = np.ones(values.shape[1], bool)
            eligible[:len(keys)] &= term_mode != 'edges'
            eligible[len(keys):] &= term_mode != 'nodes'
            if not eligible.any():
                raise ValueError(f'No supported features on source axis {axis_number}; choose another source/support mode.')
        saved_states = (json.loads((path / 'selected_states.json').read_text()) if (path / 'selected_states.json').is_file() else meta.get('states', []))
        for state in saved_states:
            if state['state_id'] in state_ids:
                for field in ('pdb_sha256', 'mapping_sha256'):
                    token, checksum = (state['state_id'], field), state.get(field)
                    if checksum:
                        if token in state_hashes and state_hashes[token] != checksum:
                            raise ValueError('Source axes refer to different structure/mapping revisions for the same state.')
                        state_hashes[token] = checksum
        identity_path = path / 'residue_identities.json'
        source_identities = json.loads(identity_path.read_text()) if identity_path.is_file() else identity_snapshot(store, project, system, saved_states, keys)
        if identity_path.is_file() and meta.get('residue_identity_sha256') and _digest(source_identities) != meta['residue_identity_sha256']:
            raise ValueError('Source identity snapshot differs from its provenance; rerun that source analysis.')
        for sid in state_ids:
            rows = source_identities.get(sid, [])
            if sid in identities and identities[sid] != rows:
                raise ValueError('Sources disagree on structural correspondence; use matching input snapshots.')
            identities[sid] = rows
        reference_names = {row['key']: row.get('reference_name') for rows in source_identities.values() for row in rows if row.get('reference_name')}
        names = {model['model_id']: model.get('name', model['model_id']) for model in meta.get('models', [])}
        axes.append(dict(axis=axis_number, model_a_id=axis['model_a_id'], model_b_id=axis['model_b_id'],
                         name=f"{names.get(axis['model_a_id'], axis['model_a_id'])} − {names.get(axis['model_b_id'], axis['model_b_id'])}"))
        for column in np.flatnonzero(eligible):
            is_node = column < len(keys)
            indices = [int(column)] if is_node else edges[column - len(keys)].tolist()
            residue_keys = [keys[i] for i in indices]
            term_id = ('node:' if is_node else 'edge:') + '--'.join(sorted(residue_keys))
            labels = [f"{reference_names.get(key) or (key.split('_')[2] if len(key.split('_')) == 3 else 'res')}_{key.split('_')[1]}" for key in residue_keys]
            features.append(dict(feature_id=f'axis{axis_number}:{term_id}', axis=axis_number, term_id=term_id,
                                 term_type='node' if is_node else 'edge', keys=residue_keys,
                                 canonical_identity=' − '.join(labels), residue_indices=indices,
                                 source_column=int(column), edge_index=None if is_node else int(column - len(keys))))
            columns.append(values[:, column])
        if _digest(json.loads((path / 'analysis_metadata.json').read_text())) != _digest(meta):
            raise ValueError('A source changed while reading it; retry with an immutable saved analysis.')
        provenance.append(dict(**request, metadata_sha256=_digest(meta), npz_sha256=hashlib.sha256(source_bytes).hexdigest(),
            source_state_ids=source_states, support_hash=meta.get('support_hash'),
            model_ids=meta.get('model_ids', []), sample_ids=meta.get('sample_ids', []), states=saved_states,
            gauge='zero_sum (inherited persisted PHASE decomposition)', models=meta.get('models', [])))
    if not features:
        raise ValueError('No features remain on the frozen source support for these states and terms.')
    return np.column_stack(columns), features, provenance, axes, identities, canonical


def build(store, project_id, system_id, cluster_id, *, sources, state_ids=None, scheme_id=None, labels=None,
          target=None, reference=None, comparison_mode='single', support_mode='common_support', term_mode='both',
          permutations=5000, stability_repeats=200, min_coverage=.8, seed=0, contexts=None, restrict_permutations=False,
          cv_groups=None, module_distance=.4, predictive=True, annotations=None, name=None, progress_callback=None,
          state_label_pair=None, state_label_snapshot=None, overlap_policy='error'):
    system = store.get_system(project_id, system_id)
    if state_label_pair:
        if scheme_id or labels or comparison_mode != 'single':
            raise ValueError('State label pairs use automatic membership and one pair per analysis, without per-analysis labels.')
        snapshot = state_label_snapshot or resolve_pair(system, state_label_pair, overlap_policy)
        if state_ids and set(state_ids) != set(snapshot['state_ids']):
            raise ValueError('Label pair membership includes all matching states; do not supply a partial state list.')
        state_ids = snapshot['state_ids']
        labels = snapshot['labels']
        target, reference = snapshot['categories']
        state_label_snapshot = snapshot
    state_ids = state_ids or []
    if not set(state_ids) <= set(system.states) or len(state_ids) < 6 or len(state_ids) > 500:
        raise ValueError('Choose 6–500 existing experimental states.')
    scheme = get_scheme(store, project_id, system_id, scheme_id) if scheme_id else None
    if bool(scheme_id) == bool(labels):
        raise ValueError('Choose a saved scheme OR supply explicit labels.')
    labels = dict(scheme['labels'] if scheme else labels)
    if not all(state in labels and isinstance(labels[state], str) and labels[state].strip() for state in state_ids):
        raise ValueError('Every selected state needs a nonempty label.')
    labels = {state: labels[state] for state in state_ids}
    categories = sorted(set(labels.values()))
    counts = {label: list(labels.values()).count(label) for label in categories}
    if comparison_mode == 'single':
        if target not in counts or reference is not None and (reference not in counts or reference == target):
            raise ValueError('Choose a valid target and a different reference (or all other labels).')
        comparisons = [dict(target=target, reference=reference)]
    elif comparison_mode == 'one_vs_rest':
        comparisons = [dict(target=label, reference=None) for label in categories if counts[label] >= 4 and len(state_ids) - counts[label] >= 4]
    elif comparison_mode == 'pairwise':
        import itertools
        comparisons = [dict(target=a, reference=b) for a, b in itertools.combinations(categories, 2) if min(counts[a], counts[b]) >= 3]
    else:
        raise ValueError('Choose single, one_vs_rest or pairwise comparison mode.')
    if not comparisons or len(comparisons) > 28:
        raise ValueError('No eligible comparisons, or more than 28 label comparisons requested.')
    def progress(message, current, total):
        if progress_callback:
            progress_callback(message, current, total)
    progress('Reading persisted contributions; no model fitting or energy recomputation', 0, len(comparisons) + 2)
    X, features, provenance, axes, identities, keys = load_features(store, project_id, system_id, cluster_id, sources, state_ids, support_mode, term_mode)
    from urllib.parse import urlparse
    annotations = annotations or []
    if not isinstance(annotations, list) or any(not isinstance(a, dict) for a in annotations) or len(annotations) > 1000:
        raise ValueError('At most 1000 user literature annotations are allowed.')
    for annotation in annotations:
        if annotation.get('residue_key') not in keys or not annotation.get('source') or not annotation.get('motif'):
            raise ValueError('Literature annotations require an exact canonical residue_key, motif and source.')
        if annotation.get('url') and (urlparse(annotation['url']).scheme not in ('http', 'https') or not urlparse(annotation['url']).netloc):
            raise ValueError('Literature URLs must be explicit http/https links.')
    config = dict(sources=sources, state_ids=state_ids, labels=labels, scheme_snapshot=scheme, comparisons=comparisons,
                  state_label_snapshot=state_label_snapshot,
                  support_mode=support_mode, term_mode=term_mode, permutations=permutations, stability_repeats=stability_repeats,
                  min_coverage=min_coverage, seed=seed, contexts=contexts, restrict_permutations=restrict_permutations,
                  cv_groups=cv_groups, module_distance=module_distance, predictive=predictive, annotations=annotations)
    implementation = hashlib.sha256(Path(__file__).read_bytes() + Path(compute_candidates.__code__.co_filename).read_bytes()).hexdigest()
    cache_key = _digest(dict(config=config, provenance=provenance, implementation=implementation, identities=identities))
    identifier = str(uuid.uuid5(uuid.NAMESPACE_URL, f'phase:{ANALYSIS_TYPE}:{cache_key}'))
    root = cluster_directory(store, project_id, system_id, cluster_id) / 'analyses' / ANALYSIS_TYPE
    destination = root / identifier
    if (destination / 'analysis_metadata.json').is_file():
        progress('Reusing identical candidate discovery result', 1, 1)
        return json.loads((destination / 'analysis_metadata.json').read_text())
    result = compute_candidates(X, features, state_ids, labels, comparisons=comparisons, permutations=permutations, seed=seed,
        stability_repeats=stability_repeats, min_coverage=min_coverage, contexts=contexts, restrict_permutations=restrict_permutations,
        cv_groups=cv_groups, module_distance=module_distance, predictive=predictive,
        progress=lambda message, current, total: progress(message, current + 1, total + 2))
    metadata = dict(analysis_id=identifier, analysis_type=ANALYSIS_TYPE, cluster_id=cluster_id, schema_version=1,
        created_at=datetime.now(timezone.utc).isoformat(), name=name or f"Label candidates · {target or comparison_mode}",
        state_ids=state_ids, model_ids=sorted({mid for source in provenance for mid in source['model_ids']}),
        sample_ids=sorted({sid for source in provenance for sid in source['sample_ids']}),
        cache_key=cache_key, implementation_sha256=implementation, sources=provenance, parameters=config,
        mutation_policy='included and annotated; no permanent exclusion', identity_sha256=_digest(identities))
    from importlib.metadata import version, PackageNotFoundError
    metadata['software_versions'] = {'numpy': np.__version__}
    for package in ['scipy', 'scikit-learn']:
        try:
            metadata['software_versions'][package] = version(package)
        except PackageNotFoundError:
            metadata['software_versions'][package] = 'not installed'
    result.update(metadata=metadata, states=[dict(state_id=state, name=system.states[state].name, label=labels[state]) for state in state_ids],
                  axes=axes, n_features=len(features), support_mode=support_mode,
                  support_scope='Intersection of original source-wide support and selected-state observations; unchanged by label-pair focus' if support_mode == 'common_support' else 'Per-state observed masks; incomplete features descriptive only',
                  label_counts=counts, identities_file='residue_identities.json')
    # Optional annotations are user-authored; never infer biology from numbering.
    selections = []
    setup_root = cluster_directory(store, project_id, system_id, cluster_id) / 'ui_setups'
    from phase.potts.comparative_report import load_selections
    for path in setup_root.glob('*.json'):
        try:
            selections.extend(load_selections(setup_root.parent, [path.stem], keys))
        except (OSError, ValueError, KeyError, TypeError):
            continue
    result['selections'] = [dict(selection_id=r['selection_id'], name=r['name'], residue_keys=r['residue_keys']) for r in selections]
    for row in result['terms']:
        row['selection_ids'] = [s['selection_id'] for s in selections if set(row['keys']) & set(s['residue_keys'])]
        row['mutation_states'] = [sid for sid, records in identities.items() if any(r['key'] in row['keys'] and r['mutated'] is True for r in records)]
        row['annotations'] = [annotation for annotation in annotations if annotation['residue_key'] in row['keys']]
    for row in result['modules']:
        row['selection_overlap'] = [dict(name=s['name'], residue_count=len(set(row['residue_keys']) & set(s['residue_keys']))) for s in selections if set(row['residue_keys']) & set(s['residue_keys'])]
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.label-candidates-', dir=root) as temporary:
        staging = Path(temporary) / identifier; staging.mkdir()
        for filename, data in [('analysis_metadata.json', metadata), ('candidate_report.json', result), ('residue_identities.json', identities)]:
            _write_json(staging / filename, clean_json(data))
        summary = {key: value for key, value in result.items() if key != 'terms'}
        summary['n_terms'] = len(result['terms'])
        _write_json(staging / 'candidate_summary.json', summary)
        # Immutable per-comparison/axis indexes avoid parsing every candidate for a 50-row UI page.
        term_root = staging / 'term_pages'; term_root.mkdir()
        for comparison in result['comparisons']:
            for axis in axes:
                rows = [row for row in result['terms'] if row['comparison_id'] == comparison['comparison_id'] and row['axis'] == axis['axis']]
                _write_json(term_root / f"{comparison['comparison_id']}-axis{axis['axis']}.json", rows)
        np.savez_compressed(staging / 'state_feature_matrix.npz', values=X, observed=np.isfinite(X),
            state_ids=np.asarray(state_ids, str), residue_keys=np.asarray(keys, str),
            feature_ids=np.asarray([f['feature_id'] for f in features], str), feature_axis=np.asarray([f['axis'] for f in features]))
        for filename, rows in [('label_summary.csv', result['comparisons']), ('term_statistics.csv', result['terms']),
            ('module_statistics.csv', result['modules']), ('stability_selection.csv', [{k: row.get(k) for k in ['comparison_id', 'feature_id', 'stability_frequency', 'median_abs_coefficient', 'coefficient_sign_consistency', 'median_selected_rank', 'loo_recurrence']} for row in result['terms']]),
            ('cv_metrics.csv', result['ablation']), ('ablation.csv', result['ablation']), ('permutation_null.csv', result['permutation_null'])]:
            with (staging / filename).open('w', newline='') as stream:
                fields = sorted({key for row in rows for key in row}) or ['status']
                writer = csv.DictWriter(stream, fieldnames=fields); writer.writeheader()
                for row in rows:
                    writer.writerow({key: json.dumps(value) if isinstance(value, (list, dict)) else value for key, value in row.items()})
        try:
            staging.replace(destination)
        except OSError:
            # Two identical requests may finish concurrently; the deterministic artifact is equivalent.
            if not (destination / 'analysis_metadata.json').is_file():
                raise
            existing = json.loads((destination / 'analysis_metadata.json').read_text())
            if existing.get('cache_key') != cache_key:
                raise
            metadata = existing
    progress('Candidate report ready', len(comparisons) + 2, len(comparisons) + 2)
    return metadata


def analysis_directory(store, project, system, cluster, identifier):
    return cluster_directory(store, project, system, cluster) / 'analyses' / ANALYSIS_TYPE / str(uuid.UUID(str(identifier)))


def read_result(directory, **filters):
    directory = Path(directory)
    indexed = (directory / 'candidate_summary.json').is_file()
    result = json.loads((directory / ('candidate_summary.json' if indexed else 'candidate_report.json')).read_text())
    rows = result.pop('terms', [])
    if not filters:
        result.setdefault('n_terms', len(rows))
        return result
    if indexed:
        comparisons = [c for c in result['comparisons'] if not filters.get('comparison_id') or c['comparison_id'] == filters['comparison_id']]
        axes = [a for a in result['axes'] if filters.get('axis') is None or a['axis'] == filters['axis']]
        rows = []
        for comparison in comparisons:
            for axis in axes:
                rows.extend(json.loads((directory / 'term_pages' / f"{comparison['comparison_id']}-axis{axis['axis']}.json").read_text()))
    for field in ['comparison_id', 'term_type', 'module_id', 'feature_id', 'term_id']:
        if filters.get(field):
            rows = [row for row in rows if row.get(field) == filters[field]]
    if filters.get('axis') is not None:
        rows = [row for row in rows if row['axis'] == filters['axis']]
    if filters.get('selection_id'):
        rows = [row for row in rows if filters['selection_id'] in row.get('selection_ids', [])]
    if filters.get('exclude_mutations'):
        rows = [row for row in rows if not row.get('mutation_states')]
    if filters.get('max_q') is not None:
        rows = [row for row in rows if row['bh_q'] is not None and row['bh_q'] <= filters['max_q']]
    if filters.get('min_effect'):
        rows = [row for row in rows if row['rank_biserial'] is not None and abs(row['rank_biserial']) >= filters['min_effect']]
    if filters.get('min_support'):
        rows = [row for row in rows if row['observed_fraction'] >= filters['min_support']]
    rows.sort(key=lambda row: (-(abs(row['rank_biserial']) if row['rank_biserial'] is not None else -1), row['feature_id']))
    total = len(rows); offset = max(0, int(filters.get('offset', 0))); limit = min(200, max(1, int(filters.get('limit', 50))))
    return dict(terms=rows if filters.get('_all_terms') else rows[offset:offset + limit], total=total, offset=offset, limit=limit)


def structure_network(directory, comparison_id, axis, **filters):
    """All filtered, nonzero associations, independent of the ranking table page."""
    directory = Path(directory)
    summary = read_result(directory)
    comparison = next((c for c in summary['comparisons'] if c['comparison_id'] == comparison_id), None)
    if comparison is None or axis not in [a['axis'] for a in summary['axes']]:
        raise ValueError('Choose an existing label comparison and one PHASE axis.')
    rows = read_result(directory, comparison_id=comparison_id, axis=axis, _all_terms=True, **filters)['terms']
    rows = [r for r in rows if r['rank_biserial'] is not None and abs(r['rank_biserial']) > 0]
    fields = ['feature_id', 'canonical_identity', 'term_type', 'rank_biserial', 'residue_indices',
              'keys', 'bh_q', 'inference', 'mutation_states', 'support_count']
    return dict(**_structure_basis(directory, comparison), terms=[{key: r.get(key) for key in fields} for r in rows],
                total=len(rows))


def _structure_basis(directory, comparison):
    with np.load(Path(directory) / 'state_feature_matrix.npz', allow_pickle=False) as data:
        keys = data['residue_keys'].astype(str).tolist()
    identities = json.loads((Path(directory) / 'residue_identities.json').read_text())
    return dict(residue_keys=keys,
        residue_labels={r['key']: f"{r['reference_name']} ({r['key']})" for records in identities.values()
                        for r in records if r.get('reference_name')},
        mutations={sid: [r for r in identities.get(sid, []) if r.get('mutated') is True] for sid in comparison['state_ids']},
        identity_available={sid: bool(identities.get(sid)) for sid in comparison['state_ids']})


def automatic_candidates(directory, comparison_id, min_effect=.5, min_recurrence=1., max_q=.05,
                         min_stability=0., min_loo=0., term_type=None, selection_id=None,
                         exclude_mutations=False, exploratory=False):
    summary = read_result(directory)
    comparison = next((c for c in summary['comparisons'] if c['comparison_id'] == comparison_id), None)
    if comparison is None:
        raise ValueError('Choose an existing label comparison.')
    rows = read_result(directory, comparison_id=comparison_id, _all_terms=True)['terms']
    criteria = dict(min_effect=min_effect, min_recurrence=min_recurrence, max_q=max_q,
                    min_stability=min_stability, min_loo=min_loo)
    rows = cross_axis_candidates(rows, [a['axis'] for a in summary['axes']], **criteria)
    families = {kind: sum(r['term_type'] == kind for r in rows) for kind in ['node', 'edge']}
    # Display restrictions are deliberately applied after the full-family correction.
    if term_type:
        rows = [r for r in rows if r['term_type'] == term_type]
    if selection_id:
        rows = [r for r in rows if selection_id in r['selection_ids']]
    if exclude_mutations:
        rows = [r for r in rows if not r['mutation_states']]
    selected = [r for r in rows if r['qualified'] or exploratory and r['strength_pass']]
    strong = [r for r in rows if r['strength_pass']]
    diagnostics = dict(
        failures={reason: sum(reason in r['evidence_failures'] for r in strong)
                  for reason in ['consensus_q', 'stability', 'loo']},
        best_consensus_q=min((r['consensus_q'] for r in strong), default=None),
        best_unadjusted_p=min((r['combined_p'] for r in strong), default=None),
        strong_node_count=sum(r['term_type'] == 'node' for r in strong),
        strong_edge_count=sum(r['term_type'] == 'edge' for r in strong),
        strong_residue_count=len({key for r in strong for key in r['keys']}),
        supported_residue_count=len({key for r in rows if r['qualified'] for key in r['keys']}))
    return dict(**_structure_basis(directory, comparison), terms=selected, total=len(selected),
        source_analysis_id=summary['metadata']['analysis_id'], comparison=comparison,
        automatic_implementation_sha256=hashlib.sha256(Path(__file__).read_bytes() + Path(cross_axis_candidates.__code__.co_filename).read_bytes()).hexdigest(),
        supported_count=sum(r['qualified'] for r in rows), strong_count=sum(r['strength_pass'] for r in rows),
        diagnostics=diagnostics,
        tested_terms=sum(families.values()), correction_families=families,
        axes=summary['axes'], criteria=criteria, exploratory=exploratory,
        single_axis=len(summary['axes']) == 1,
        method='Median absolute rank-biserial; all-axis max-p intersection-union test; BY FDR separately for nodes and edges within this comparison. Missing axes/tests count as p=1. No cross-run pooling.',
        disclaimer=DISCLAIMER)


def term_detail(directory, comparison_id, feature_id):
    directory = Path(directory)
    rows = read_result(directory, comparison_id=comparison_id, feature_id=feature_id)['terms']
    if not rows:
        raise ValueError('Candidate term not found.')
    result = read_result(directory)
    with np.load(directory / 'state_feature_matrix.npz', allow_pickle=False) as data:
        index = data['feature_ids'].tolist().index(feature_id)
        values = data['values'][:, index]
        residue_keys = data['residue_keys'].tolist()
    identities = json.loads((directory / 'residue_identities.json').read_text())
    comparison = next(c for c in result['comparisons'] if c['comparison_id'] == comparison_id)
    related = read_result(directory, comparison_id=comparison_id, term_id=rows[0]['term_id'], limit=200)['terms']
    related.sort(key=lambda row: row['axis'])
    return dict(term=rows[0], residue_keys=residue_keys,
        axis_effects=[dict(axis=r['axis'], rank_biserial=r['rank_biserial'], bh_q=r['bh_q'], mean_difference=r['mean_difference']) for r in related],
        values=clean_json([dict(**state, value=value,
        identities=[r for r in identities.get(state['state_id'], []) if r['key'] in rows[0]['keys']]) for state, value in zip(result['states'], values) if state['state_id'] in comparison['state_ids']]))


def export(directory, destination):
    with zipfile.ZipFile(destination, 'w', zipfile.ZIP_DEFLATED) as archive:
        for filename in ['analysis_metadata.json', 'candidate_report.json', 'candidate_summary.json', 'residue_identities.json', 'state_feature_matrix.npz',
                         'label_summary.csv', 'term_statistics.csv', 'module_statistics.csv', 'stability_selection.csv',
                         'cv_metrics.csv', 'permutation_null.csv', 'ablation.csv']:
            path = Path(directory) / filename
            if path.is_file() and not path.is_symlink():
                archive.write(path, filename)
        archive.writestr('README.txt', DISCLAIMER + '\nPositive effect = higher contribution in target label, not automatically more A-like/B-like.\nNo missing measurements are imputed. See candidate_report.json for support scope, validation status and limitations.\n')
