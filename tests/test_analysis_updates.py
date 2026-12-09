"""Coverage checks must stay lightweight; updates retain all original inputs."""
import json
from types import SimpleNamespace
import uuid

import numpy as np
import pytest

from phase.services.analysis_updates import (coverage_for_analysis, list_state_coverage, read_source,
                                            prepare_update, execute_update)
from tests.test_experimental_benchmark import store, run


def source(store, kind='delta_energy', **options):
    identifier = str(uuid.uuid4())
    directory = store.root / 'analyses' / kind / identifier
    directory.mkdir(parents=True)
    metadata = dict(analysis_id=identifier, analysis_type=kind, model_a_id='a', model_b_id='b',
                    sample_ids=['s0'], frame_limits={'s0': 1}, seed=37, energy_bins=90,
                    md_label_mode='assigned', drop_invalid=False, common_residue_keys=['res_2_SER', 'res_3_ALA'], **options)
    for sample in store.sample_entries:
        sample.update(missing_residue_keys=[], missing_label=-2)
    (directory / 'analysis_metadata.json').write_text(json.dumps(metadata))
    return identifier, directory, read_source(directory)[1]


def staged_result(params):
    directory = params['output_directory']
    directory.mkdir()
    metadata = {'analysis_id': directory.name, 'sample_ids': params.get('sample_ids', [])}
    (directory / 'analysis_metadata.json').write_text(json.dumps(metadata))
    np.savez(directory / 'analysis.npz', sample_ids=metadata['sample_ids'])
    return metadata


def test_coverage_reports_included_ready_unbuilt_ambiguous_and_static_only(store, monkeypatch):
    identifier, directory, _ = source(store)
    store.states['s1'].descriptor_file = None  # Already assigned: no descriptors needed to evaluate energies.
    store.states['s2'].n_frames = 50
    store.states['new'] = SimpleNamespace(name='NEW', n_frames=0, descriptor_file=None)
    store.sample_entries.append({**store.sample_entries[3], 'sample_id': 'duplicate'})
    monkeypatch.setattr(np, 'load', lambda *a, **k: pytest.fail('Coverage must not load NPZ data'))
    result = list_state_coverage(store, 'p', 's', 'c')['analyses'][0]
    assert result['analysis_id'] == identifier
    assert result['included_state_ids'] == ['s0']
    missing = {s['state_id']: s for s in result['missing_states']}
    assert missing['s1']['eligible'] and missing['s2']['eligible']
    assert 's3' not in missing  # Ambiguous assignments cannot prove frozen support.
    assert 'new' not in missing  # Unknown support is no longer suggested.
    benchmark = coverage_for_analysis({'analysis_type': 'experimental_structure_benchmark', 'state_ids': ['s0']},
                                      store.states, store.sample_entries)
    assert 's2' not in {s['state_id'] for s in benchmark['missing_states']}
    parameter = coverage_for_analysis({'analysis_type': 'model_pair_hotspots', 'mode': 'parameter'}, store.states, [])
    assert not parameter['missing_states'] and parameter['not_applicable']


def test_prepare_rejects_stale_duplicate_included_unready_and_traversal_inputs(store):
    identifier, directory, revision = source(store)
    assert prepare_update(store, 'p', 's', 'c', 'delta_energy', identifier, ['s1'], revision)[1][0]['sample_id'] == 's1'
    for states in ([], ['s0'], ['absent'], ['s1', 's1']):
        with pytest.raises(ValueError, match='eligible'):
            prepare_update(store, 'p', 's', 'c', 'delta_energy', identifier, states, revision)
    with pytest.raises(ValueError, match='changed'):
        prepare_update(store, 'p', 's', 'c', 'delta_energy', identifier, ['s1'], 'stale')
    with pytest.raises(ValueError):
        prepare_update(store, 'p', 's', 'c', '../delta_energy', identifier, ['s1'], revision)
    with pytest.raises(ValueError):
        prepare_update(store, 'p', 's', 'c', 'delta_energy', '../source', ['s1'], revision)


def test_delta_update_preserves_pair_inputs_frame_limits_and_runs_one_process(store, monkeypatch):
    import phase.potts.analysis_run as module
    identifier, directory, revision = source(store)
    before = (directory / 'analysis_metadata.json').read_bytes()
    received = {}
    def update(**params):
        received.update(params)
        return {'metadata': staged_result(params)}
    monkeypatch.setattr(module, 'upsert_delta_energy_analysis', update)
    assert execute_update(store, 'p', 's', 'c', 'delta_energy', identifier, ['s2', 's1'], revision, lambda *a: None)['analysis_id'] == identifier
    assert received['sample_ids'] == ['s0', 's2', 's1']
    assert received['frame_limits'] == {'s0': 1}
    assert received['model_a_ref'] == 'a' and received['model_b_ref'] == 'b'
    assert received['seed'] == 37 and received['energy_bins'] == 90
    assert received['n_workers'] == 1 and received['drop_invalid'] is False
    assert before != (directory / 'analysis_metadata.json').read_bytes()
    assert len(list(directory.parent.iterdir())) == 1


def test_benchmark_update_replaces_same_id_and_keeps_annotation_snapshot(store):
    original = run(store)
    directory = store.root / 'analyses' / 'experimental_structure_benchmark' / original['analysis_id']
    before = {p.name: p.read_bytes() for p in directory.iterdir()}
    store.states['new'] = SimpleNamespace(name='New PDB', n_frames=1, descriptor_file='newdesc.npz', pdb_file='new.pdb')
    (store.root / 'new.pdb').write_text('new static source')
    np.savez(store.root / 'new.npz', labels=[[0, 0, 0]], frame_state_ids=['new'])
    store.sample_entries.append({'sample_id': 'new', 'state_id': 'new', 'type': 'md_eval', 'path': 'new.npz'})
    updated = execute_update(store, 'p', 's', 'c', original['analysis_type'], original['analysis_id'], ['new'],
                             read_source(directory)[1], lambda *a: None)
    assert updated['analysis_id'] == original['analysis_id']
    assert updated['state_ids'] == original['state_ids'] + ['new']
    assert updated['label_scheme_snapshot'] == original['label_scheme_snapshot']
    assert updated['parameters']['state_samples']['new'] == 'new'
    assert before != {p.name: p.read_bytes() for p in directory.iterdir()}
    assert updated['created_at'] == original['created_at']
    assert updated['updated_at'] and not updated['immutable']
    assert len(list(directory.parent.iterdir())) == 1
    for filename in ('analysis_metadata.json', 'summary.json', 'provenance.json'):
        content = json.loads((directory / filename).read_text())
        assert (content.get('metadata') or content)['analysis_id'] == original['analysis_id']
    assert not [p for p in store.root.glob('.analysis-update-*') if p.is_dir()]


def test_update_assigns_missing_labels_in_same_process_before_analysis(store, monkeypatch):
    import phase.workflows.clustering as clustering
    import phase.potts.analysis_run as analysis
    identifier, _, revision = source(store)
    store.states['s1'].residue_keys = ['res_2_SER', 'res_3_ALA']
    store.states['s1'].missing_residue_keys = []
    store.sample_entries = [s for s in store.sample_entries if s['state_id'] != 's1']
    def assign(*args, **kwargs):
        assert args[-1] == 's1' and kwargs['workers'] == 1
        return {'sample_id': 'assigned', 'state_id': 's1', 'type': 'md_eval'}
    monkeypatch.setattr(clustering, 'evaluate_state_with_models', assign)
    store.save_sample_entry = lambda *args: store.sample_entries.append(args[-1])
    def update(**params):
        assert params['sample_ids'] == ['s0', 'assigned']
        return {'metadata': staged_result(params)}
    monkeypatch.setattr(analysis, 'upsert_delta_energy_analysis', update)
    execute_update(store, 'p', 's', 'c', 'delta_energy', identifier, ['s1'], revision, lambda *a: None)


def test_hotspot_update_keeps_reference_groups_distinct_from_added_preferences(store, monkeypatch):
    import phase.potts.hotspots as module
    identifier, _, revision = source(store, 'model_pair_hotspots', mode='ensemble',
        reference_sample_ids_a=['s0'], reference_sample_ids_b=['s1'], block_length=75, bootstrap=100)
    received = {}
    def update(*args, **params):
        received.update(params)
        return staged_result(params)
    monkeypatch.setattr(module, 'run_hotspot_analysis', update)
    execute_update(store, 'p', 's', 'c', 'model_pair_hotspots', identifier, ['s2'], revision, lambda *a: None)
    assert received['reference_a'] == ['s0'] and received['reference_b'] == ['s1']
    assert received['sample_ids'] == ['s0', 's2']
    assert received['block_length'] == 75 and received['bootstrap'] == 100


def test_endpoint_update_reads_summary_sample_ids_and_preserves_top_edges(store, monkeypatch):
    import phase.potts.analysis_run as module
    identifier, directory, _ = source(store, 'endpoint_frustration', top_k_edges=12)
    metadata = read_source(directory)[0]
    metadata['summary'] = {'sample_ids': metadata.pop('sample_ids')}
    (directory / 'analysis_metadata.json').write_text(json.dumps(metadata))
    received = {}
    def update(**params):
        received.update(params)
        return {'metadata': staged_result(params)}
    monkeypatch.setattr(module, 'upsert_endpoint_frustration_analysis', update)
    result = execute_update(store, 'p', 's', 'c', 'endpoint_frustration', identifier, ['s1'],
                            read_source(directory)[1], lambda *a: None)
    assert result['analysis_id'] == identifier
    assert received['sample_ids'] == ['s0', 's1'] and received['top_k_edges'] == 12
    assert received['n_workers'] == 1


def test_deleted_or_unrecorded_original_samples_are_not_silently_dropped(store):
    identifier, directory, revision = source(store)
    store.sample_entries = [s for s in store.sample_entries if s['sample_id'] != 's0']
    with pytest.raises(ValueError, match='deleted'):
        prepare_update(store, 'p', 's', 'c', 'delta_energy', identifier, ['s1'], revision)
    metadata = read_source(directory)[0]
    metadata.pop('sample_ids')
    (directory / 'analysis_metadata.json').write_text(json.dumps(metadata))
    with pytest.raises(ValueError, match='not recorded'):
        prepare_update(store, 'p', 's', 'c', 'delta_energy', identifier, ['s1'], read_source(directory)[1])


@pytest.mark.parametrize('failure', ['compute', 'publish', 'concurrent'])
def test_failed_updates_leave_previous_result_intact(store, monkeypatch, failure):
    import phase.services.analysis_updates as module
    from pathlib import Path
    identifier, directory, revision = source(store)
    (directory / 'analysis.npz').write_bytes(b'original arrays')
    before = {p.name: p.read_bytes() for p in directory.iterdir()}
    def compute(*args):
        output = args[-1]
        staged_result({'output_directory': output})
        if failure == 'compute':
            raise RuntimeError('failed computation')
        if failure == 'concurrent':
            meta = read_source(directory)[0]
            meta['concurrent_edit'] = True
            (directory / 'analysis_metadata.json').write_text(json.dumps(meta))
    monkeypatch.setattr(module, '_compute_update', compute)
    rename = Path.rename
    def publish(path, target):
        if failure == 'publish' and path.name == identifier and path.parent.name.startswith('.analysis-update-'):
            raise OSError('failed publication')
        return rename(path, target)
    monkeypatch.setattr(Path, 'rename', publish)
    with pytest.raises((RuntimeError, ValueError, OSError)):
        execute_update(store, 'p', 's', 'c', 'delta_energy', identifier, ['s1'], revision, lambda *a: None)
    assert (directory / 'analysis.npz').read_bytes() == b'original arrays'
    if failure == 'concurrent':
        assert read_source(directory)[0]['concurrent_edit']
    else:
        assert before == {p.name: p.read_bytes() for p in directory.iterdir()}
    assert len(list(directory.parent.iterdir())) == 1
    assert not [p for p in store.root.glob('.analysis-update-*') if p.is_dir()]


@pytest.mark.parametrize('kind', ['delta_energy', 'endpoint_frustration'])
def test_real_pair_update_publishes_valid_paths_without_duplicate_analysis(store, monkeypatch, kind):
    import phase.potts.analysis_run as module
    monkeypatch.setattr(module, 'ProjectStore', lambda **kwargs: store)
    store.ensure_cluster_directories = lambda *a: {'system_dir': store.root, 'cluster_dir': store.root}
    function = module.upsert_delta_energy_analysis if kind == 'delta_energy' else module.upsert_endpoint_frustration_analysis
    original = function(project_id='p', system_id='s', cluster_id='c', model_a_ref='a', model_b_ref='b',
                        sample_ids=['s1'], n_workers=1)['metadata']
    directory = store.root / 'analyses' / kind / original['analysis_id']
    updated = execute_update(store, 'p', 's', 'c', kind, original['analysis_id'], ['s2'],
                             read_source(directory)[1], lambda *a: None)
    assert updated['analysis_id'] == original['analysis_id']
    assert len(list(directory.parent.iterdir())) == 1
    assert (store.root / updated['paths']['analysis_npz']).is_file()
    if kind == 'delta_energy':
        with np.load(directory / 'analysis.npz') as data:
            assert data['sample_ids'].tolist() == ['s1', 's2']
            for path in data['component_sample_paths']:
                assert '.analysis-update-' not in str(path) and (store.root / str(path)).is_file()
    else:
        assert (store.root / updated['paths']['sample_framewise_dir'] / 's2.npz').is_file()


def test_real_hotspot_update_keeps_id_and_final_npz_path(store):
    from phase.potts.hotspots import run_hotspot_analysis
    original = run_hotspot_analysis('p', 's', 'c', store=store, model_a_id='a', model_b_id='b',
                                   reference_a=['s0'], reference_b=['s1'], sample_ids=['s2'], bootstrap=0)
    directory = store.root / 'analyses' / 'model_pair_hotspots' / original['analysis_id']
    updated = execute_update(store, 'p', 's', 'c', 'model_pair_hotspots', original['analysis_id'], ['s3'],
                             read_source(directory)[1], lambda *a: None)
    assert updated['analysis_id'] == original['analysis_id']
    assert len(list(directory.parent.iterdir())) == 1
    assert (store.root / updated['paths']['summary_npz']).is_file()
    assert '.analysis-update-' not in updated['paths']['summary_npz']


def test_tag_benchmark_coverage_excludes_unrelated_and_overlapping_states():
    from types import SimpleNamespace
    from phase.services.analysis_updates import coverage_for_analysis
    states = {sid: SimpleNamespace(name=sid, labels=tags, n_frames=1, descriptor_file='d.npz')
              for sid, tags in [('a', ['A']), ('b', ['B']), ('both', ['A', 'B']), ('other', ['ligand'])]}
    metadata = dict(analysis_type='experimental_structure_benchmark', state_ids=['a'],
                    label_scheme_snapshot=dict(source='state_labels', categories=['A', 'B'], overlap_policy='exclude'))
    coverage = coverage_for_analysis(metadata, states, [])
    assert [s['state_id'] for s in coverage['missing_states']] == ['b']


def test_update_suggestions_require_superset_of_frozen_support_without_loading_arrays(store, monkeypatch):
    source(store)
    store.sample_entries[1]['missing_residue_keys'] = ['res_3_ALA']
    # More available residues is fine, but losing a previously scored residue is not.
    monkeypatch.setattr(np, 'load', lambda *a, **k: pytest.fail('Compact support metadata should suffice'))
    choices = list_state_coverage(store, 'p', 's', 'c')['analyses'][0]['missing_states']
    assert 's1' not in [row['state_id'] for row in choices]
    assert 's2' in [row['state_id'] for row in choices]
