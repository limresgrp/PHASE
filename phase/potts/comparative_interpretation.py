"""Read-only interpretation of a frozen structural report and its scoring support."""
import hashlib
import json
from pathlib import Path

import numpy as np

from phase.analysis.experimental_benchmark import clean_json
from phase.io.alignment import _SEQUENCE_LETTERS


def identity_snapshot(store, project, system_id, states, keys):
    """Use verified correspondence, retaining actual names (including protonation)."""
    from phase.potts.comparative_report import _digest
    from phase.workflows.reference_states import load_alignment
    system = store.get_system(project, system_id)
    reference = {r['residue_key']: r for r in getattr(system, 'reference_residue_records', [])}
    output = {}
    for saved in states:
        rows = []
        state = system.states.get(saved['state_id'])
        alignment = None
        try:
            if state and saved.get('mapping_sha256') == _digest(state.residue_mapping):
                candidate = load_alignment(store, system, state)
                if candidate and candidate.get('target_sha256') == saved.get('pdb_sha256'):
                    ref = store.resolve_path(project, system_id, system.reference_pdb_file)
                    if hashlib.sha256(ref.read_bytes()).hexdigest() == candidate.get('reference_sha256'):
                        alignment = candidate
        except (OSError, ValueError, AttributeError):
            pass
        targets = {f"{r['chain_id']}:{r['resid']}{r.get('insertion_code', '')}": r
                   for r in (alignment or {}).get('target_residue_records', [])}
        for key in keys:
            original = reference.get(key, {})
            mapped = (alignment or {}).get('residue_mapping', {}).get(key)
            target = targets.get(mapped, {})
            reference_name = original.get('resname') if alignment else None
            actual = target.get('resname')
            if state and getattr(state, 'alignment_status', '') == 'reference' and not alignment:
                # Still require the original PDB bytes for reference-state identity.
                try:
                    pdb = store.resolve_path(project, system_id, state.pdb_file)
                    ref = store.resolve_path(project, system_id, system.reference_pdb_file)
                    if (hashlib.sha256(pdb.read_bytes()).hexdigest() == saved.get('pdb_sha256')
                            == hashlib.sha256(ref.read_bytes()).hexdigest()):
                        reference_name = original.get('resname')
                        actual = reference_name
                        mapped = f"{original['chain_id']}:{original['resid']}{original.get('insertion_code', '')}"
                except (OSError, KeyError):
                    pass
            letters = [_SEQUENCE_LETTERS.get(str(name).upper(), 'X') for name in (reference_name, actual)]
            mismatch = letters[0] != letters[1] if 'X' not in letters else None
            rows.append(dict(key=key, reference_name=reference_name, actual_name=actual,
                             target_identity=mapped, mutated=mismatch,
                             status='mismatch' if mismatch else 'matched' if mismatch is False else 'unknown'))
        output[saved['state_id']] = rows
    return output


def load_interpretation(directory, *, identities=None, mutation_policy='include'):
    """Project without writing or narrowing the original all-state support scope."""
    from phase.potts.comparative_report import aggregate_report, _digest
    if mutation_policy not in ('include', 'exclude'):
        raise ValueError('Choose include or exclude for mutation_policy.')
    directory = Path(directory)
    stored = json.loads((directory / 'report_summary.json').read_text())
    with np.load(directory / 'analysis.npz', allow_pickle=False) as archive:
        arrays = {k: archive[k] for k in archive.files}
    snapshot = directory / 'residue_identities.json'
    identities = json.loads(snapshot.read_text()) if snapshot.is_file() else (identities or {})
    expected = stored.get('metadata', {}).get('residue_identity_sha256')
    if snapshot.is_file() and expected and _digest(identities) != expected:
        raise ValueError('Residue identity snapshot differs from report provenance; rerun the report.')
    keys, edges = arrays['residue_keys'].tolist(), arrays['edges']
    n = len(keys)
    mutated = {r['key'] for rows in identities.values() for r in rows if r['mutated'] is True}
    excluded_nodes = np.array([key in mutated for key in keys])
    excluded = np.r_[excluded_nodes, excluded_nodes[edges].any(axis=1)]
    original_common = arrays['common_support'].astype(bool)
    report = stored
    if mutation_policy == 'exclude':
        terms = arrays['term_contributions'].copy()
        terms[:, excluded] = np.nan
        report, projected = aggregate_report(terms, keys, edges, stored['states'], stored['selections'],
            support_mode=stored.get('support_mode', 'common_support'), term_mode=stored.get('term_mode', 'both'))
        arrays.update(projected)
        report['metadata'] = {**stored['metadata'], 'original_support_hash': stored.get('support_hash'),
                              'display_projection': 'exclude sequence mismatches across all report states'}
        for field in ('support_hash', 'common_node_count', 'common_edge_count', 'common_term_count'):
            report['metadata'][field] = report[field]
    report['mutation_policy'] = mutation_policy
    report['display_configuration_sha256'] = _digest(dict(mutation_policy=mutation_policy,
        identity_sha256=_digest(identities), support_hash=report.get('support_hash'),
        term_mode=report.get('term_mode'), state_ids=arrays['state_ids'].tolist()))
    report['identity_qc'] = dict(mutated_keys=sorted(mutated),
        excluded_nodes=int(excluded_nodes.sum()) if mutation_policy == 'exclude' else 0,
        excluded_edges=int(excluded[n:].sum()) if mutation_policy == 'exclude' else 0,
        removed_common_nodes=int((excluded[:n] & original_common[:n]).sum()) if mutation_policy == 'exclude' else 0,
        removed_common_edges=int((excluded[n:] & original_common[n:]).sum()) if mutation_policy == 'exclude' else 0,
        states=[dict(state_id=s['state_id'], mutations=sum(r['mutated'] is True for r in identities.get(s['state_id'], [])),
                     unknown=n - sum(r['mutated'] is not None for r in identities.get(s['state_id'], []))) for s in stored['states']],
        provenance='frozen identity snapshot' if snapshot.is_file() else 'verified current alignment; unavailable identities remain unknown')
    # Pearson uses ONE original all-state common support, never a pairwise intersection.
    common = arrays['common_support'].astype(bool)
    features = arrays['term_contributions'][:, common]
    matrix = np.full((len(features), len(features)), np.nan)
    if features.shape[1] >= 2:
        centered = features - features.mean(axis=1, keepdims=True)
        norm = np.linalg.norm(centered, axis=1)
        valid = norm > 1e-12
        normalized = np.divide(centered, norm[:, None], out=np.zeros_like(centered), where=valid[:, None])
        correlations = np.clip(normalized @ normalized.T, -1, 1)
        matrix = np.where(valid[:, None] & valid[None, :], 1 - correlations, np.nan)
    report['local_similarity'] = dict(metric='1 - Pearson r of raw per-term model contrasts',
        term_count=int(common.sum()), support_scope='all report states', distances=clean_json(matrix),
        caveat='Profile similarity, not coordinate RMSD or an outlier/significance test. Constant profiles are unavailable.')
    return report, arrays, identities


def contribution_stats(values):
    values = np.asarray(values, float)
    values = values[np.isfinite(values)]
    positive = values[values > 0].sum()
    negative = values[values < 0].sum()
    absolute = np.abs(values).sum()
    return dict(net=float(values.sum()) if len(values) else None, absolute=float(absolute) if len(values) else None,
                positive=float(positive) if len(values) else None, negative=float(negative) if len(values) else None,
                supported=int(len(values)), changed=int(np.count_nonzero(values)),
                unchanged=int(np.count_nonzero(values == 0)),
                cancellation=float(1 - abs(values.sum()) / absolute) if absolute > 0 else None)


def pair_insights(report, arrays, a, b):
    terms = arrays['term_contributions']
    scoring = arrays.get('scoring_support', np.broadcast_to(arrays['common_support'], terms.shape)).astype(bool)
    paired = scoring[a] & scoring[b]
    differences = np.where(paired, terms[b] - terms[a], np.nan)
    n = len(arrays['residue_keys'])
    rows = []
    for region, mask in zip(report['selections'], arrays['selection_term_masks']):
        rows.append(dict(selection_id=region['selection_id'], **contribution_stats(differences[np.asarray(mask, bool)])))
    return dict(total=contribution_stats(differences), nodes=contribution_stats(differences[:n]),
                edges=contribution_stats(differences[n:]), regions=rows)
