"""Lightweight state coverage and reproducible extensions of saved analyses."""
from copy import deepcopy
from datetime import datetime, timezone
import fcntl
import hashlib
import json
from pathlib import Path
import tempfile
import uuid

from phase.services.project_store import _write_json


KINDS = {'delta_energy', 'endpoint_frustration', 'model_pair_hotspots', 'experimental_structure_benchmark'}


def analysis_directory(store, project, system, cluster, kind, identifier):
    if kind not in KINDS:
        raise ValueError('This analysis type does not support state updates.')
    identifier = str(uuid.UUID(identifier))
    entry = store.get_cluster_entry(project, system, cluster)
    path = store.resolve_path(project, system, entry['path'])
    root = path if path.is_dir() else path.parent
    return root / 'analyses' / kind / identifier


def read_source(directory):
    raw = (Path(directory) / 'analysis_metadata.json').read_bytes()
    return json.loads(raw), hashlib.sha256(raw).hexdigest()


def coverage_for_analysis(metadata, states, samples):
    kind = metadata['analysis_type']
    if kind == 'model_pair_hotspots' and metadata.get('mode') == 'parameter':
        return {'missing_states': [], 'included_state_ids': [],
                'not_applicable': 'Parameter-only hotspots do not evaluate states.'}
    by_state = {}
    for sample in samples:
        state_id = sample.get('state_id') or (sample.get('params') or {}).get('state_id')
        if sample.get('type') == 'md_eval' and state_id:
            by_state.setdefault(str(state_id), []).append(sample)
    selected = set(metadata.get('sample_ids') or (metadata.get('summary') or {}).get('sample_ids') or [])
    if kind == 'experimental_structure_benchmark':
        included = set(metadata.get('state_ids') or [])
    else:
        included = {sid for sid, entries in by_state.items() if any(s['sample_id'] in selected for s in entries)}
        included.update(str(s['state_id']) for s in metadata.get('samples', [])
                        if s.get('state_id') and s.get('sample_id') in selected)
    eligible_tag_ids = None
    snapshot = metadata.get('label_scheme_snapshot') or {}
    if kind == 'experimental_structure_benchmark' and snapshot.get('source') == 'state_labels':
        from types import SimpleNamespace
        from phase.services.state_labels import resolve_pair
        eligible_tag_ids = set(resolve_pair(SimpleNamespace(states=states), snapshot['categories'], snapshot.get('overlap_policy', 'error'))['state_ids'])
    missing = []
    for sid, state in sorted(states.items(), key=lambda item: item[1].name.casefold()):
        if eligible_tag_ids is not None and sid not in eligible_tag_ids:
            continue
        frames = int(getattr(state, 'n_frames', 0) or 0)
        if sid in included or (kind == 'experimental_structure_benchmark' and frames > 1):
            continue
        entries = by_state.get(sid, [])
        reason = None
        if len(entries) > 1:
            reason = 'Multiple assigned MD samples: select the intended sample in a new analysis.'
        elif kind == 'experimental_structure_benchmark' and frames != 1:
            reason = 'Build descriptors for this PDB-only state first.'
        elif not entries and (not getattr(state, 'descriptor_file', None) or frames < 1):
            reason = 'Build descriptors and assign this state first.'
        missing.append({'state_id': sid, 'name': state.name, 'n_frames': frames,
                        'sample_id': entries[0]['sample_id'] if len(entries) == 1 else None,
                        'needs_assignment': not entries, 'eligible': reason is None, 'reason': reason})
    return {'missing_states': missing, 'included_state_ids': sorted(included)}


def list_state_coverage(store, project, system, cluster):
    states = store.get_system(project, system).states
    samples = store.list_samples(project, system, cluster)
    entry = store.get_cluster_entry(project, system, cluster)
    path = store.resolve_path(project, system, entry['path'])
    root = path if path.is_dir() else path.parent
    results = []
    for kind in sorted(KINDS):
        for directory in sorted((root / 'analyses' / kind).glob('*')):
            if not (directory / 'analysis_metadata.json').is_file():
                continue
            try:
                metadata, revision = read_source(directory)
                metadata = {**metadata, 'analysis_type': kind}
                coverage = coverage_for_analysis(metadata, states, samples)
                coverage = _preserve_frozen_support(store, project, system, cluster, directory, metadata, coverage, samples)
                results.append({'analysis_id': directory.name, 'analysis_type': kind,
                                'source_revision': revision, **coverage})
            except (ValueError, KeyError, TypeError) as exc:
                results.append({'analysis_id': directory.name, 'analysis_type': kind,
                                'missing_states': [], 'error': str(exc)})
    return {'analyses': results}


def prepare_update(store, project, system, cluster, kind, identifier, state_ids, revision):
    directory = analysis_directory(store, project, system, cluster, kind, identifier)
    metadata, current = read_source(directory)
    if current != revision:
        raise ValueError('Analysis changed. Refresh the state coverage before updating.')
    if kind != 'experimental_structure_benchmark':
        original = metadata.get('sample_ids') or (metadata.get('summary') or {}).get('sample_ids')
        if not original:
            raise ValueError('Original sample inputs are not recorded. Create a new analysis instead.')
        available = {s['sample_id'] for s in store.list_samples(project, system, cluster)}
        if not set(original) <= available:
            raise ValueError('An original sample was deleted. Create a new analysis with valid inputs instead.')
    coverage = coverage_for_analysis({**metadata, 'analysis_type': kind},
        store.get_system(project, system).states, store.list_samples(project, system, cluster))
    coverage = _preserve_frozen_support(store, project, system, cluster, directory, metadata, coverage, store.list_samples(project, system, cluster))
    candidates = {s['state_id']: s for s in coverage['missing_states'] if s['eligible']}
    if not state_ids or len(set(state_ids)) != len(state_ids) or not set(state_ids) <= set(candidates):
        raise ValueError('Choose distinct, eligible states missing from this analysis.')
    return metadata, [candidates[sid] for sid in state_ids]


def execute_update(store, project, system, cluster, kind, identifier, state_ids, revision, progress):
    """Build off to the side, then replace the selected result with rollback on error."""
    original, _ = prepare_update(store, project, system, cluster, kind, identifier, state_ids, revision)
    destination = analysis_directory(store, project, system, cluster, kind, identifier)
    required_keys = set(original.get('common_residue_keys', []))
    if 'common_residue_keys' not in original:
        from phase.analysis.support_inspection import read_support
        keys, _, nodes, _ = read_support(destination)
        required_keys = {key for key, included in zip(keys, nodes) if included}
    cluster_dir = destination.parents[2]
    with tempfile.TemporaryDirectory(prefix='.analysis-update-', dir=cluster_dir) as temporary:
        staged = Path(temporary) / identifier
        _compute_update(store, project, system, cluster, kind, identifier, state_ids, revision, progress, staged)
        metadata, _ = read_source(staged)
        if 'common_residue_keys' in metadata and not required_keys <= set(metadata['common_residue_keys']):
            raise ValueError('Update would remove residues from frozen common support. Create a separate analysis for this cohort.')
        if metadata.get('analysis_id') != identifier or not (staged / 'analysis.npz').is_file():
            raise ValueError('Updated analysis is incomplete or has a different ID.')
        metadata.update(created_at=original.get('created_at') or metadata.get('created_at'),
                        updated_at=datetime.now(timezone.utc).isoformat())
        if original.get('name'):
            metadata['name'] = original['name']
        if kind == 'experimental_structure_benchmark':
            metadata['immutable'] = False
        _write_json(staged / 'analysis_metadata.json', metadata)
        if (staged / 'summary.json').is_file():
            summary = json.loads((staged / 'summary.json').read_text())
            summary['metadata'] = metadata
            _write_json(staged / 'summary.json', summary)
        if (staged / 'provenance.json').is_file():
            _write_json(staged / 'provenance.json', metadata)
        progress('Replacing saved analysis', 1, 1)
        # Serialize publishers and reject jobs computed from a now-stale snapshot.
        # The old directory is retained until the complete replacement is installed.
        with (cluster_dir / f'.analysis-update-{kind}-{identifier}.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if read_source(destination)[1] != revision:
                raise ValueError('Analysis changed while updating. Refresh and retry.')
            backup = Path(temporary) / 'previous'
            destination.rename(backup)
            try:
                staged.rename(destination)
            except BaseException:
                backup.rename(destination)
                raise
        return metadata


def _compute_update(store, project, system, cluster, kind, identifier, state_ids, revision, progress, output_directory):
    metadata, added = prepare_update(store, project, system, cluster, kind, identifier, state_ids, revision)
    # Assignment happens in this same job, never as nested RQ jobs (one worker is enough).
    added_samples = []
    for i, state in enumerate(added):
        progress(f"Preparing {state['name']}", i, len(added) + 1)
        sample_id = state['sample_id']
        if not sample_id:
            from phase.workflows.clustering import evaluate_state_with_models
            sample = evaluate_state_with_models(project, system, cluster, state['state_id'], store=store, workers=1)
            store.save_sample_entry(project, system, cluster, sample['sample_id'], sample)
            sample_id = sample['sample_id']
        added_samples.append(sample_id)

    if kind == 'experimental_structure_benchmark':
        from phase.analysis.experimental_benchmark import run_experimental_benchmark
        params = deepcopy(metadata['parameters'])
        params.update(state_ids=list(dict.fromkeys(metadata['state_ids'] + state_ids)),
                      label_scheme=deepcopy(metadata['label_scheme_snapshot']), name=metadata.get('name'))
        snapshot = metadata['label_scheme_snapshot']
        if snapshot.get('source') == 'state_annotations':
            from phase.services.state_labels import annotation_snapshot
            params['label_scheme'] = annotation_snapshot(store.get_system(project, system), params['state_ids'])
        if snapshot.get('source') == 'state_labels':
            # Updating explicitly re-resolves the entire current tagged cohort.
            from phase.services.state_labels import resolve_pair
            current = resolve_pair(store.get_system(project, system), snapshot['categories'], snapshot.get('overlap_policy', 'error'))
            wanted = list(dict.fromkeys(metadata['state_ids'] + state_ids))
            if not set(wanted) <= set(current['state_ids']):
                raise ValueError('Original states no longer have the selected labels. Run a new benchmark for the changed cohort.')
            current.update(state_ids=wanted, labels={sid: current['labels'][sid] for sid in wanted},
                           state_labels={sid: current['state_labels'][sid] for sid in wanted})
            params.update(state_ids=wanted, label_scheme=current, state_subset=wanted if params.get('state_subset') is not None else None)
        if params.get('hotspots_mode') == 'ensemble':
            from phase.potts.hotspots import suggested_references
            samples = store.list_samples(project, system, cluster)
            models = {m['model_id']: m for m in store.list_potts_models(project, system, cluster)}
            reference_pool = set(metadata['sample_ids']) - set(params.get('state_samples', {}).values())
            for contrast in params['contrasts']:
                for side in ('a', 'b'):
                    if contrast.get(f'reference_{side}') is None:
                        mid = contrast[f'model_{side}_id']
                        refs = [sid for sid in suggested_references(models[mid], samples) if sid in reference_pool]
                        if not refs:
                            raise ValueError('Original benchmark reference groups cannot be recovered. Run a new benchmark with explicit references.')
                        contrast[f'reference_{side}'] = refs
        params.setdefault('state_samples', {}).update(dict(zip(state_ids, added_samples)))
        # Preserve the original annotation snapshot; new structures may remain unlabelled.
        return run_experimental_benchmark(project, system, cluster, store=store,
                                          progress_callback=progress, output_directory=output_directory, **params)

    selected = list(dict.fromkeys((metadata.get('sample_ids') or metadata.get('summary', {}).get('sample_ids') or []) + added_samples))
    available = {s['sample_id'] for s in store.list_samples(project, system, cluster)}
    if not set(selected) <= available:
        raise ValueError('An original sample was deleted. Create a new analysis with valid inputs instead.')
    if kind == 'model_pair_hotspots':
        from phase.potts.hotspots import run_hotspot_analysis
        return run_hotspot_analysis(project, system, cluster, store=store,
            model_a_id=metadata['model_a_id'], model_b_id=metadata['model_b_id'], mode=metadata['mode'],
            reference_a=metadata['reference_sample_ids_a'], reference_b=metadata['reference_sample_ids_b'],
            sample_ids=selected, block_length=metadata['block_length'], bootstrap=metadata['bootstrap'],
            seed=metadata['seed'], support_mode=metadata.get('support_mode', 'raw'), progress_callback=progress, output_directory=output_directory)

    from phase.potts.analysis_run import upsert_delta_energy_analysis, upsert_endpoint_frustration_analysis
    params = dict(project_id=project, system_id=system, cluster_id=cluster,
                  model_a_ref=metadata['model_a_id'], model_b_ref=metadata['model_b_id'], sample_ids=selected,
                  md_label_mode=metadata.get('md_label_mode', 'assigned'),
                  drop_invalid=metadata.get('drop_invalid', True), n_workers=1, progress_callback=progress,
                  output_directory=output_directory, support_mode=metadata.get('support_mode', 'raw'))
    if kind == 'delta_energy':
        output = upsert_delta_energy_analysis(**params, frame_limits=metadata.get('frame_limits'),
                                             seed=metadata.get('seed', 0), energy_bins=metadata.get('energy_bins', 80))
    else:
        output = upsert_endpoint_frustration_analysis(**params, top_k_edges=max(1, int(metadata.get('top_k_edges', 2000))))
    return output['metadata']


def _preserve_frozen_support(store, project, system, cluster, directory, metadata, coverage, samples):
    """Only suggest assigned states containing every previously scored residue."""
    from phase.analysis.support_inspection import read_support
    import numpy as np
    if 'common_residue_keys' in metadata:
        required_keys = set(metadata['common_residue_keys'])
        keys = None
    else:
        try:
            keys, edges, nodes, pairs = read_support(directory)
        except (KeyError, ValueError, FileNotFoundError):
            return {**coverage, 'missing_states': [], 'support_notice': 'Rerun this older analysis to record frozen common support before automatic updates.'}
        required = nodes.copy()
        if pairs.any():
            required[np.unique(edges[pairs])] = True
        required_keys = {keys[i] for i in np.flatnonzero(required)}
    compatible = []
    for row in coverage['missing_states']:
        if not row.get('sample_id'):
            state = store.get_system(project, system).states[row['state_id']]
            if getattr(state, 'descriptor_file', None) and hasattr(state, 'missing_residue_keys') and required_keys <= set(getattr(state, 'residue_keys', [])) - set(state.missing_residue_keys):
                compatible.append(row)
            continue
        sample = next(s for s in samples if s['sample_id'] == row['sample_id'])
        if sample.get('missing_label') == -2 and 'missing_residue_keys' in sample:
            if not required_keys.intersection(sample['missing_residue_keys']):
                compatible.append(row)
            continue
        if keys is None:
            with np.load(directory.parents[2] / 'cluster.npz', allow_pickle=False) as data:
                keys = data['residue_keys'].astype(str).tolist()
        rel = (sample.get('paths') or {}).get('summary_npz') or sample.get('path')
        if not rel:
            continue
        path = store.resolve_path(project, system, rel)
        if not path.is_file():
            path = directory.parents[2] / rel
        try:
            with np.load(path, allow_pickle=False) as data:
                labels = data['labels']
                if labels.ndim != 2 or labels.shape[1] != len(keys) or not len(labels):
                    continue
                observed = (labels != -2).all(axis=0)
                if required_keys <= {keys[i] for i in np.flatnonzero(observed)}:
                    compatible.append(row)
        except (OSError, ValueError, KeyError):
            continue
    return {**coverage, 'missing_states': compatible}
