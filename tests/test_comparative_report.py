import json
from types import SimpleNamespace

import numpy as np
import pytest

from phase.potts.comparative_report import aggregate_report, build_comparative_report, load_selections
from tests.test_experimental_benchmark import store, run


def pure(n=3):
    states = [{'state_id': f's{i}', 'name': f'State {i}'} for i in range(n)]
    terms = np.array([[1., 2., np.nan, 3.], [3., -1., 4., 1.], [0., 5., 2., -2.]])
    if n > 3:
        terms = np.concatenate([terms, np.tile(terms[1], (n - 3, 1))])
    regions = [{'selection_id': 'a', 'name': 'Region A', 'residue_indices': [0]}, {'selection_id': 'b', 'name': 'Region B', 'residue_indices': [1]}]
    return terms[:n], ['res_1_A', 'res_2_B', 'res_3_C'], [(0, 1)], states, regions


@pytest.mark.parametrize('n', [2, 3, 30])
def test_two_three_and_n_state_differences_sign_ranks_and_antisymmetry(n):
    report, arrays = aggregate_report(*pure(n))
    assert len(report['pairs']) == n * (n - 1) // 2
    np.testing.assert_allclose(arrays['global_delta'], -arrays['global_delta'].T)
    np.testing.assert_allclose(np.diag(arrays['global_delta']), 0)
    assert arrays['global_scores'][0] == 6 and arrays['global_scores'][1] == 3
    assert report['pairs'][0]['global_delta'] == -3
    assert report['pairs'][0]['selections'][0]['name'] == 'Region B'
    assert report['pairs'][0]['selections'][0]['delta'] == -5
    assert 'toward model A' in report['pairs'][0]['explanation']


def test_selection_aggregation_common_mask_overlap_and_nonexhaustive_fractions():
    report, arrays = aggregate_report(*pure())
    np.testing.assert_allclose(arrays['selection_scores'], [[4, 5], [4, 0], [-2, 3]])
    assert report['overlap'] and report['selection_overlap'][0]['shared_edges'] == 1
    assert report['selection_overlap'][0]['shared_nodes'] == 0
    assert not report['exhaustive_partition']
    assert 'not a fraction of global' in report['share_label']
    assert report['common_nodes'] == 2 and report['common_edges'] == 1
    assert np.isnan(arrays['term_contributions'][0, 2])
    assert report['coverage'][0]['poor_support']
    assert report == aggregate_report(*pure())[0]  # deterministic explanation and ordering
    with pytest.raises(ValueError, match='partition'):
        aggregate_report(*pure(), declared_partition=True)


def test_node_and_edge_totals_reconstruct_selection_scores_on_common_support():
    report, arrays = aggregate_report(*pure())
    for k, mask in enumerate(arrays['selection_term_masks']):
        used = mask & arrays['common_support']
        nodes = arrays['term_contributions'][:, :3][:, used[:3]].sum(axis=1)
        edges = arrays['term_contributions'][:, 3:][:, used[3:]].sum(axis=1)
        np.testing.assert_allclose(nodes + edges, arrays['selection_scores'][:, k])
        for p in report['pairs']:
            row = next(r for r in p['selections'] if r['selection_id'] == report['selections'][k]['selection_id'])
            assert row['delta'] == pytest.approx((nodes + edges)[p['j']] - (nodes + edges)[p['i']])


def test_zero_change_and_missing_only_selection_are_distinguished():
    terms, keys, edges, states, selections = pure()
    terms[:, 0] = 0
    regions = [selections[0], {'selection_id': 'missing', 'name': 'Missing region', 'residue_indices': [2]}]
    report, arrays = aggregate_report(terms, keys, edges, states, regions, include_edges=False)
    assert report['selection_scores'][0] == [0, None]
    assert all(r['share_absolute_selected_change'] is None for r in report['pairs'][0]['selections'])
    assert 'unavailable, not zero' in report['pairs'][0]['explanation']
    assert not arrays['common_support'][2]
    report, _ = aggregate_report(terms * np.nan, keys, edges, states, regions)
    assert report['global_scores'] == [None] * 3


def test_partition_validation_and_duplicate_or_invalid_states():
    terms, keys, edges, states, selections = pure()
    regions = [dict(selection_id=str(i), name=str(i), residue_indices=[i]) for i in range(3)]
    report, _ = aggregate_report(terms, keys, edges, states, regions, include_edges=False, declared_partition=True)
    assert report['exhaustive_partition'] and not report['overlap']
    states[1] = states[0]
    with pytest.raises(ValueError, match='distinct'):
        aggregate_report(terms, keys, edges, states, selections)


@pytest.fixture
def prepared(store):
    keys = ['res_2_SER', 'res_3_ALA', 'res_4_TYR']
    for state in store.states.values():
        state.residue_mapping = {key: f'resid {i + 2}' for i, key in enumerate(keys)}
    directory = store.root / 'ui_setups'; directory.mkdir()
    for identifier, indices in [('left', [0]), ('right', [1, 2])]:
        (directory / f'{identifier}.json').write_text(json.dumps({'setup_type': 'residue_selection', 'name': identifier,
            'payload': {'blocks': [{'residue_indices': indices}]}}))
    return store


def build(store, **kwargs):
    return build_comparative_report('p', 's', 'c', store=store, state_ids=['s0', 's1', 's2'],
                                   axis={'model_a_id': 'a', 'model_b_id': 'b'}, selection_ids=kwargs.pop('selection_ids', ['left']), **kwargs)


def test_cache_reused_when_selections_change_and_invalidated_when_assignment_changes(prepared):
    store = prepared
    first = build(store)
    assert all(d['source'] == 'computed' for d in first['dependencies'])
    second = build(store, selection_ids=['right'])
    assert all(d['source'] == 'cache' for d in second['dependencies'])
    assert [d['cache_key'] for d in first['dependencies']] == [d['cache_key'] for d in second['dependencies']]
    np.savez(store.root / 's1.npz', labels=[[0, 1, 1]], frame_state_ids=['s1'])
    third = build(store)
    assert [d['source'] for d in third['dependencies']] == ['cache', 'computed', 'cache']
    directory = store.root / 'analyses' / third['analysis_type'] / third['analysis_id']
    assert {'report_summary.json', 'analysis.npz', 'coverage.csv', 'selection_overlap.csv', 'selection_contributions.csv'} <= {p.name for p in directory.iterdir()}


def test_existing_benchmark_terms_are_reused_with_matching_provenance(prepared):
    store = prepared
    benchmark = run(store)
    result = build(store)
    assert all(d['source'] == f"benchmark:{benchmark['analysis_id']}" for d in result['dependencies'])
    path = store.root / 'analyses' / result['analysis_type'] / result['analysis_id'] / 'analysis.npz'
    benchmark_path = store.root / 'analyses' / benchmark['analysis_type'] / benchmark['analysis_id'] / 'analysis.npz'
    with np.load(path) as data, np.load(benchmark_path) as source:
        # Benchmark union includes another axis's edge; compare exact retained columns.
        columns = [0, 1, 2] + [3 + source['edges'].tolist().index(e) for e in data['edges'].tolist()]
        np.testing.assert_allclose(data['term_contributions'], source['term_contributions'][0, :3][:, columns])


@pytest.mark.parametrize('case', ['missing_selection', 'empty_selection', 'same_models', 'unknown_model', 'mapping', 'multi_frame', 'score_mode'])
def test_invalid_inputs_fail_explicitly_without_leaving_report(prepared, case):
    store = prepared
    params = dict(state_ids=['s0', 's1'], axis={'model_a_id': 'a', 'model_b_id': 'b'}, selection_ids=['left'])
    if case == 'missing_selection': params['selection_ids'] = ['absent']
    if case == 'empty_selection': params['selection_ids'] = []
    if case == 'same_models': params['axis']['model_b_id'] = 'a'
    if case == 'unknown_model': params['axis']['model_b_id'] = 'unknown'
    if case == 'mapping': store.states['s1'].residue_mapping = {}
    if case == 'multi_frame': store.states['s1'].n_frames = 100
    if case == 'score_mode': params['support_mode'] = 'invalid'
    with pytest.raises((ValueError, FileNotFoundError)):
        build_comparative_report('p', 's', 'c', store=store, **params)
    assert not list(store.root.glob('analyses/comparative_structural_report/*'))


def test_selection_traversal_and_empty_canonical_match_rejected(prepared):
    with pytest.raises(ValueError): load_selections(prepared.root, ['../outside'], ['res_2_SER'])
    with pytest.raises(ValueError): load_selections(prepared.root, ['right'], ['res_2_SER'])


def test_theophylline_production_regression_matches_independently_crosschecked_components():
    from pathlib import Path
    fixture = Path(__file__).parent / 'fixtures'
    reference = json.loads((fixture / 'comparative_theophylline.json').read_text())
    with np.load(fixture / 'comparative_theophylline.npz', allow_pickle=False) as data:
        report, arrays = aggregate_report(data['term_contributions'], data['residue_keys'].astype(str).tolist(),
                                          data['edges'], reference['states'], reference['selections'])
    np.testing.assert_allclose(arrays['global_scores'], reference['expected_global_scores'], atol=1e-10)
    np.testing.assert_allclose(arrays['selection_scores'], reference['expected_selection_scores'], atol=1e-10)
    assert [report['states'][i]['name'] for i in np.argsort(arrays['global_scores'])] == ['8PWN', '5MZJ', '8A2O']
    assert report['overlap']


def test_cli_config_uses_the_same_numerical_report(prepared, monkeypatch, capsys):
    from phase.scripts.potts_comparative_report import main
    import phase.services.project_store as module
    monkeypatch.setattr(module, 'ProjectStore', lambda *a, **kw: prepared)
    monkeypatch.setenv('PHASE_DATA_ROOT', 'before-cli-test')
    config = prepared.root / 'request.json'
    config.write_text(json.dumps(dict(state_ids=['s0', 's1'], selection_ids=['left'], axis={'model_a_id': 'a', 'model_b_id': 'b'})))
    assert main(['--root', str(prepared.root), '--project-id', 'p', '--system-id', 's', '--cluster-id', 'c', '--config', str(config)]) == 0
    metadata = json.loads(capsys.readouterr().out)
    assert metadata['analysis_type'] == 'comparative_structural_report'
    assert metadata['support_mode'] == 'common_support'


def test_reversed_axis_reuses_benchmark_terms_with_the_opposite_sign(prepared):
    benchmark = run(prepared)
    forward = build(prepared)
    reverse = build_comparative_report('p', 's', 'c', store=prepared, state_ids=['s0', 's1', 's2'],
        axis={'model_a_id': 'b', 'model_b_id': 'a'}, selection_ids=['left'])
    base = prepared.root / 'analyses' / 'comparative_structural_report'
    a = json.loads((base / forward['analysis_id'] / 'report_summary.json').read_text())
    b = json.loads((base / reverse['analysis_id'] / 'report_summary.json').read_text())
    np.testing.assert_allclose(b['global_scores'], -np.asarray(a['global_scores']))
    assert all(d['source'] == f"benchmark:{benchmark['analysis_id']}" for d in reverse['dependencies'])


def test_missing_assignment_is_created_with_one_process_before_scoring(prepared, monkeypatch):
    import phase.workflows.clustering as module
    sample = next(s for s in prepared.sample_entries if s['state_id'] == 's2')
    prepared.sample_entries.remove(sample)
    calls = []
    def assign(*args, **kwargs):
        calls.append((args, kwargs))
        return sample
    monkeypatch.setattr(module, 'evaluate_state_with_models', assign)
    prepared.save_sample_entry = lambda *args: prepared.sample_entries.append(args[-1])
    result = build(prepared)
    assert len(calls) == 1 and calls[0][1]['workers'] == 1
    assert result['sample_ids'] == ['s0', 's1', 's2']


@pytest.mark.parametrize('include_edges', [True, False])
def test_drilldown_reconstructs_region_and_preserves_common_support(tmp_path, include_edges):
    from phase.potts.comparative_report import report_drilldown
    terms, keys, edges, states, regions = pure()
    # Finite for the selected pair but absent in another report state: still excluded.
    terms[2, 0] = np.nan
    report, arrays = aggregate_report(terms, keys, edges, states, regions, include_edges=include_edges)
    np.savez_compressed(tmp_path / 'analysis.npz', **arrays)
    detail = report_drilldown(tmp_path, 's0', 's1', 'a')
    expected = next(s['delta'] for s in report['pairs'][0]['selections'] if s['selection_id'] == 'a')
    assert detail['selection_delta'] == expected
    assert detail['nodes'][0]['delta'] is None
    assert detail['nodes'][0]['source_observed'] and detail['nodes'][0]['destination_observed']
    assert not detail['nodes'][0]['common_support']
    assert sum((detail[k] or 0) for k in ('node_delta', 'edge_delta')) == (expected or 0)
    if include_edges:
        # A missing endpoint in the third state also excludes the incident edge.
        assert detail['interactions'][0]['delta'] is None
        assert detail['interactions'][0]['keys'] == keys[:2]
    else:
        assert not detail['interactions'] and detail['edge_delta'] is None
    reverse = report_drilldown(tmp_path, 's1', 's0', 'a')
    if expected is not None:
        assert reverse['selection_delta'] == -expected
    for args in [('absent', 's1', 'a'), ('s0', 's0', 'a'), ('s0', 's1', 'absent')]:
        with pytest.raises(ValueError):
            report_drilldown(tmp_path, *args)


def test_export_existing_report_with_focused_csvs(prepared, tmp_path):
    import csv
    import io
    import zipfile
    from phase.potts.comparative_report import report_directory, report_drilldown, export_report
    meta = build(prepared)
    directory = report_directory(prepared, 'p', 's', 'c', meta['analysis_id'])
    (directory / 'private.txt').write_text('must not be exported')
    output = tmp_path / 'report.zip'
    export_report(directory, output, state_a_id='s0', state_b_id='s1', selection_id='left')
    expected = report_drilldown(directory, 's0', 's1', 'left')
    with zipfile.ZipFile(output) as archive:
        assert 'analysis.npz' in archive.namelist() and 'report_summary.json' in archive.namelist()
        assert 'private.txt' not in archive.namelist()
        assert json.loads(archive.read('focused_decomposition.json')) == expected
        for filename, kind in [('residue_contributions.csv', 'nodes'), ('edge_contributions.csv', 'interactions')]:
            rows = list(csv.DictReader(io.StringIO(archive.read(filename).decode())))
            assert len(rows) == len(expected[kind])
            assert sum(float(r['delta']) for r in rows if r['delta']) == pytest.approx(sum(r['delta'] for r in expected[kind] if r['delta'] is not None))
    export_report(directory, output)
    with zipfile.ZipFile(output) as archive:
        assert 'focused_decomposition.json' not in archive.namelist()
    with pytest.raises(ValueError):
        export_report(directory, output, state_a_id='s0')


def test_drilldown_theophylline_regression(tmp_path):
    from phase.potts.comparative_report import report_drilldown
    fixture = __import__('pathlib').Path(__file__).parent / 'fixtures'
    meta = json.loads((fixture / 'comparative_theophylline.json').read_text())
    with np.load(fixture / 'comparative_theophylline.npz') as data:
        _, arrays = aggregate_report(data['term_contributions'], data['residue_keys'], data['edges'], meta['states'], meta['selections'])
    np.savez_compressed(tmp_path / 'analysis.npz', **arrays)
    for i, source in enumerate(meta['states']):
        for j, destination in enumerate(meta['states']):
            if i == j:
                continue
            for k, region in enumerate(meta['selections']):
                detail = report_drilldown(tmp_path, source['state_id'], destination['state_id'], region['selection_id'])
                expected = meta['expected_selection_scores'][j][k] - meta['expected_selection_scores'][i][k]
                assert detail['selection_delta'] == pytest.approx(expected)


def test_cli_exports_existing_report_without_scoring(prepared, monkeypatch, tmp_path):
    from phase.scripts.potts_comparative_report import main
    import phase.services.project_store as stores
    meta = build(prepared)
    monkeypatch.setattr(stores, 'ProjectStore', lambda *args: prepared)
    output = tmp_path / 'offline.zip'
    assert main(['--root', str(tmp_path), '--project-id', 'p', '--system-id', 's', '--cluster-id', 'c',
                 '--analysis-id', meta['analysis_id'], '--export', str(output),
                 '--source-state', 's0', '--destination-state', 's1', '--selection-id', 'left']) == 0
    assert output.is_file()
