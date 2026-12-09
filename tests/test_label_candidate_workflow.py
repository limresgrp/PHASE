import json
from pathlib import Path
from types import SimpleNamespace
import uuid
import zipfile

import numpy as np
import pytest

from phase.workflows.label_candidates import build, context, load_features, analysis_directory, read_result, term_detail, structure_network, export


@pytest.fixture
def dataset(tmp_path):
    source_id = str(uuid.uuid4())
    source = tmp_path / 'analyses' / 'comparative_structural_report' / source_id
    source.mkdir(parents=True)
    states = {f's{i}': SimpleNamespace(name=f'PDB_{i}') for i in range(7)}
    system = SimpleNamespace(states=states, reference_residue_records=[])
    store = SimpleNamespace(get_system=lambda *args: system, get_cluster_entry=lambda *args: {'path': 'cluster.npz'},
        resolve_path=lambda *args: tmp_path / args[-1], _system_dir=lambda *args: tmp_path)
    (tmp_path / 'cluster.npz').write_bytes(b'not needed for candidate energy fitting')
    keys = ['res_2', 'res_3', 'res_4']
    X = np.array([[0, 2, 1, 0], [1, 3, 1, 1], [0, 4, 1, 0], [4, 1, 1, 3], [5, 2, 1, 4], [6, 0, 1, 5], [1, 2, np.nan, 1.]])
    meta = dict(analysis_id=source_id, analysis_type='comparative_structural_report', name='Persisted axis',
        axis=dict(model_a_id='a', model_b_id='b'), models=[dict(model_id='a', name='Endpoint A'), dict(model_id='b', name='Endpoint B')],
        state_ids=list(states), model_ids=['a', 'b'], sample_ids=['assigned'], support_hash='source-frozen')
    (source / 'analysis_metadata.json').write_text(json.dumps(meta))
    (source / 'selected_states.json').write_text(json.dumps([dict(state_id=sid, name=s.name) for sid, s in states.items()]))
    identities = {sid: [dict(key=k, reference_name='THR', actual_name='ALA' if i == 0 else 'THR', target_identity=f'A:{j + 88}', mutated=i == 0) for j, k in enumerate(keys)] for i, sid in enumerate(states)}
    (source / 'residue_identities.json').write_text(json.dumps(identities))
    np.savez_compressed(source / 'analysis.npz', term_contributions=X, residue_keys=keys, edges=[[0, 1]], state_ids=list(states),
                        common_support=[True, True, False, True], scoring_support=np.tile([True, True, False, True], (7, 1)), node_observed=np.isfinite(X[:, :3]))
    config = dict(sources=[dict(analysis_type='comparative_structural_report', analysis_id=source_id, axis_index=0)],
                  state_ids=list(states)[:6], labels={f's{i}': 'reference' if i < 3 else 'target' for i in range(6)},
                  target='target', reference='reference', stability_repeats=0, predictive=False)
    return store, config, tmp_path


def test_reuses_frozen_terms_without_model_loading_and_caches_inputs(dataset):
    store, params, root = dataset
    available = context(store, 'p', 's', 'c')
    assert len(available['sources']) == 1
    first = build(store, 'p', 's', 'c', **params)
    available = context(store, 'p', 's', 'c')
    assert available['analyses'][0]['comparisons'][0] == dict(comparison_id='comparison-0', target='target', reference='reference', n_target=3, n_reference=3)
    assert first == build(store, 'p', 's', 'c', **params)
    directory = analysis_directory(store, 'p', 's', 'c', first['analysis_id'])
    report = read_result(directory)
    assert report['n_features'] == 3  # res_4 stays excluded even though selected six all have it
    assert report['metadata']['model_ids'] == ['a', 'b']
    assert report['metadata']['sources'][0]['support_hash'] == 'source-frozen'
    assert report['metadata']['mutation_policy'].startswith('included')
    rows = read_result(directory, comparison_id='comparison-0', limit=1)
    assert rows['limit'] == 1 and len(rows['terms']) == 1 and rows['total'] == 3
    detail = term_detail(directory, 'comparison-0', rows['terms'][0]['feature_id'])
    assert len(detail['values']) == 6 and detail['values'][0]['identities'][0]['target_identity'].startswith('A:')
    hidden = read_result(directory, comparison_id='comparison-0', exclude_mutations=True)
    assert hidden['total'] == 0  # all three included terms touch a mutation in s0; data itself remains stored
    assert read_result(directory, comparison_id='comparison-0')['total'] == 3
    # Interactive reads use the compact summary and indexed rows, not the full report.
    full_report = directory / 'candidate_report.json'
    saved_report = full_report.read_bytes()
    full_report.unlink()
    assert read_result(directory)['n_features'] == 3
    assert read_result(directory, comparison_id='comparison-0')['total'] == 3
    full_report.write_bytes(saved_report)
    archive = root / 'download.zip'; export(directory, archive)
    with zipfile.ZipFile(archive) as bundle:
        assert 'state_feature_matrix.npz' in bundle.namelist() and 'term_statistics.csv' in bundle.namelist()
    switched = dict(params['labels']); switched['s0'], switched['s3'] = switched['s3'], switched['s0']
    second = build(store, 'p', 's', 'c', **{**params, 'labels': switched})
    assert second['cache_key'] != first['cache_key']
    assert second['analysis_id'] != first['analysis_id']


def test_raw_data_missingness_and_duplicate_axis_rejection(dataset):
    store, config, root = dataset
    X, features, _, _, _, _ = load_features(store, 'p', 's', 'c', config['sources'], list(store.get_system().states), 'raw', 'both')
    assert np.isnan(X[-1, 2]) and len(features) == 4
    with pytest.raises(ValueError, match='repeat'):
        load_features(store, 'p', 's', 'c', config['sources'] * 2, config['state_ids'], 'common_support', 'both')
    with pytest.raises(ValueError, match='Every selected state'):
        load_features(store, 'p', 's', 'c', config['sources'], ['unavailable'], 'common_support', 'both')
    with pytest.raises(ValueError):
        analysis_directory(store, 'p', 's', 'c', '../../escape')


def test_label_pair_changes_do_not_change_source_support(dataset):
    store, config, root = dataset
    info = build(store, 'p', 's', 'c', **{**config, 'comparison_mode': 'pairwise'})
    report = read_result(analysis_directory(store, 'p', 's', 'c', info['analysis_id']))
    assert len(report['comparisons']) == 1
    assert report['comparisons'][0]['permutations'] == 20
    assert report['n_features'] == 3
    with pytest.raises(ValueError, match='eligible'):
        build(store, 'p', 's', 'c', **{**config, 'comparison_mode': 'one_vs_rest'})


def test_multiaxis_benchmark_tensor_and_conflicting_model_revision(dataset):
    import shutil
    store, config, root = dataset
    original = root / 'analyses' / 'comparative_structural_report' / config['sources'][0]['analysis_id']
    source = root / 'analyses' / 'experimental_structure_benchmark' / str(uuid.uuid4())
    source.mkdir(parents=True)
    meta = json.loads((original / 'analysis_metadata.json').read_text())
    meta.update(analysis_id=source.name, analysis_type='experimental_structure_benchmark',
                states=json.loads((original / 'selected_states.json').read_text()),
                parameters={'contrasts': [dict(model_a_id='a', model_b_id='b'), dict(model_a_id='a', model_b_id='c')]})
    meta['models'] = [*meta['models'], dict(model_id='c', name='Endpoint C')]
    (source / 'analysis_metadata.json').write_text(json.dumps(meta))
    shutil.copy(original / 'residue_identities.json', source)
    with np.load(original / 'analysis.npz') as data:
        arrays = dict(data)
    arrays['term_contributions'] = np.stack([arrays['term_contributions'], -arrays['term_contributions']])
    np.savez_compressed(source / 'analysis.npz', **arrays)
    requests = config['sources'] + [dict(analysis_type='experimental_structure_benchmark', analysis_id=source.name, axis_index=1)]
    X, features, provenance, axes, identities, keys = load_features(store, 'p', 's', 'c', requests, config['state_ids'], 'common_support', 'both')
    assert X.shape == (6, 6) and features[3]['axis'] == 1
    np.testing.assert_allclose(X[:, :3], -X[:, 3:])
    assert features[0]['term_id'] == features[3]['term_id']
    # A shared model UUID is insufficient if the underlying parameter revision differs.
    original_meta = json.loads((original / 'analysis_metadata.json').read_text())
    original_meta['models'][0]['sha256'] = 'old-parameters'
    (original / 'analysis_metadata.json').write_text(json.dumps(original_meta))
    meta['models'][0]['sha256'] = 'new-parameters'
    (source / 'analysis_metadata.json').write_text(json.dumps(meta))
    with pytest.raises(ValueError, match='revisions'):
        load_features(store, 'p', 's', 'c', requests, config['state_ids'], 'common_support', 'both')


def test_user_literature_annotations_are_explicit_and_not_inferred(dataset):
    store, config, root = dataset
    annotation = dict(residue_key='res_2', motif='User motif', source='Independent user citation', url='https://example.org/paper')
    info = build(store, 'p', 's', 'c', **config, annotations=[annotation])
    rows = read_result(analysis_directory(store, 'p', 's', 'c', info['analysis_id']), comparison_id='comparison-0')['terms']
    assert any(row['annotations'] == [annotation] for row in rows)
    with pytest.raises(ValueError, match='http'):
        build(store, 'p', 's', 'c', **config, annotations=[{**annotation, 'url': 'javascript:bad()'}])
    with pytest.raises(ValueError, match='canonical'):
        build(store, 'p', 's', 'c', **config, annotations=[{**annotation, 'residue_key': 'guessed-UniProt-offset'}])


def test_structure_network_is_independent_of_pagination_and_keeps_mutation_inventory(dataset):
    store, config, _ = dataset
    meta = build(store, 'p', 's', 'c', **config)
    directory = analysis_directory(store, 'p', 's', 'c', meta['analysis_id'])
    index = directory / 'term_pages/comparison-0-axis0.json'
    template = json.loads(index.read_text())[0]
    rows = [{**template, 'feature_id': f'node-{i}', 'rank_biserial': .8} for i in range(275)]
    rows += [{**template, 'feature_id': 'zero', 'rank_biserial': 0},
             {**template, 'feature_id': 'missing', 'rank_biserial': None}]
    index.write_text(json.dumps(rows))
    assert len(read_result(directory, comparison_id='comparison-0', limit=200)['terms']) == 200
    network = structure_network(directory, 'comparison-0', 0)
    assert len(network['terms']) == network['total'] == 275
    assert network['identity_available']['s0']
    assert network['mutations']['s0'][0]['reference_name'] == 'THR'
    assert network['mutations']['s0'][0]['actual_name'] == 'ALA'
    assert network['mutations']['s1'] == []
    assert structure_network(directory, 'comparison-0', 0, min_effect=.9)['total'] == 0
    # Mutation inventory survives candidate filtering; orange markers are chosen in the UI.
    assert structure_network(directory, 'comparison-0', 0, min_effect=.9)['mutations']['s0']


def test_state_tag_membership_and_snapshot_freeze(dataset):
    store, config, root = dataset
    system = store.get_system('p', 's')
    system.label_catalog = ['reference', 'target', 'ligand']
    for i, state in enumerate(system.states.values()):
        state.labels = ['reference' if i < 3 else 'target', 'ligand'] if i < 6 else []
    params = {k: v for k, v in config.items() if k not in ('labels', 'state_ids', 'target', 'reference')}
    result = build(store, 'p', 's', 'c', **params, state_label_pair=['reference', 'target'])
    report = read_result(analysis_directory(store, 'p', 's', 'c', result['analysis_id']))
    snapshot = report['metadata']['parameters']['state_label_snapshot']
    assert len(snapshot['state_ids']) == 6
    assert snapshot['state_labels']['s0'] == ['reference', 'ligand']
    system.states['s6'].labels = ['target']
    # Adding a tag includes the state automatically rather than silently retaining the prior six.
    revised = build(store, 'p', 's', 'c', **params, state_label_pair=['reference', 'target'])
    assert revised['analysis_id'] != result['analysis_id']
    frozen = build(store, 'p', 's', 'c', **params, state_label_pair=['reference', 'target'], state_label_snapshot=snapshot)
    assert frozen['analysis_id'] == result['analysis_id']
