import json
import numpy as np
import pytest

from phase.analysis.structural_support import compute_support_mask, support_hash, aggregate_supported
from phase.potts.comparative_report import aggregate_report, report_drilldown
from tests.test_experimental_benchmark import store
from tests.test_comparative_report import prepared


def fixture():
    # Deliberately leave a finite edge term despite its missing endpoint: it must be masked.
    terms = np.array([[1., 2., 10., 4., 5.], [2., 4., 20., 8., 8.], [3., 6., np.nan, 12., 99.]])
    keys = ['res_1_SER', 'res_2_ALA', 'res_3_TYR', 'res_4_ASP']
    edges = [(1, 2)]
    states = [dict(state_id=s, name=s) for s in 'ABC']
    regions = [dict(selection_id='all', name='All', residue_indices=[0, 1, 2, 3]),
               dict(selection_id='local', name='Local', residue_indices=[2])]
    return terms, keys, edges, states, regions


def test_fixed_intersection_missing_node_edge_and_state_set_dependence():
    terms, keys, edges, states, regions = fixture()
    mask = compute_support_mask(terms, edges, len(keys))
    assert mask.common_nodes.tolist() == [True, True, False, True]
    assert not mask.common_edges[0]
    report, arrays = aggregate_report(terms, keys, edges, states, regions)
    np.testing.assert_allclose(arrays['global_scores'], [7, 14, 21])
    assert np.isnan(arrays['term_contributions'][2, -1])
    two, _ = aggregate_report(terms[:2], keys, edges, states[:2], regions)
    assert two['global_scores'][0] == 22
    assert report['support_scope'] == 'all_selected_states'
    assert report['support_state_ids'] == ['A', 'B', 'C']
    assert report['selection_scores'][0][1] is None
    assert report['support_hash'] == support_hash(arrays['support_node_mask'], arrays['support_edge_mask'])
    np.testing.assert_allclose(aggregate_supported(arrays['term_contributions'], arrays['scoring_support']), arrays['global_scores'])


def test_raw_observed_scores_ranks_and_local_unmatched_accounting(tmp_path):
    terms, keys, edges, states, regions = fixture()
    raw, arrays = aggregate_report(terms, keys, edges, states, regions, support_mode='raw')
    np.testing.assert_allclose(arrays['global_scores'], [22, 42, 21])
    assert raw['support_scope'] == 'per_state_observed_terms'
    np.testing.assert_allclose(raw['global_ranks'], [.5, 1, 0])
    assert raw['raw_node_scores'] == [17, 34, 21]
    assert raw['raw_edge_scores'] == [5, 8, None]
    np.savez_compressed(tmp_path / 'analysis.npz', **arrays)
    detail = report_drilldown(tmp_path, 'B', 'C', 'all')
    assert detail['selection_delta'] == -21
    assert detail['paired_delta'] == 7
    assert detail['unmatched_delta'] == -28
    assert detail['paired_delta'] + detail['unmatched_delta'] == detail['selection_delta']
    missing = detail['nodes'][2]
    assert missing['delta'] is None and missing['destination'] is None
    assert not missing['destination_observed']
    reverse = report_drilldown(tmp_path, 'C', 'B', 'all')
    assert reverse['selection_delta'] == 21


def test_pair_focus_invariance_and_term_mode_independence(tmp_path):
    terms, keys, edges, states, regions = fixture()
    report, arrays = aggregate_report(terms, keys, edges, states, regions)
    np.savez_compressed(tmp_path / 'analysis.npz', **arrays)
    detail = report_drilldown(tmp_path, 'A', 'B', 'all')
    assert detail['selection_delta'] == 7
    assert detail['nodes'][2]['delta'] is None
    assert detail['interactions'][0]['delta'] is None
    for mode, expected in [('nodes', [17, 34, 21]), ('edges', [5, 8, None])]:
        projected, _ = aggregate_report(terms, keys, edges, states, regions, support_mode='raw', term_mode=mode)
        assert projected['global_scores'] == expected
    with pytest.raises(ValueError):
        compute_support_mask(terms, edges, 4, 'invalid')


def test_mode_switch_reuses_decomposition_and_snapshots_support(prepared):
    from tests.test_comparative_report import build
    import phase.potts.comparative_report as module
    common = build(prepared)
    raw = build(prepared, support_mode='raw')
    assert all(d['source'] == 'cache' for d in raw['dependencies'])
    assert common['derived_configuration_sha256'] != raw['derived_configuration_sha256']
    assert [d['cache_key'] for d in common['dependencies']] == [d['cache_key'] for d in raw['dependencies']]
    assert common['scoring_sha256'] == raw['scoring_sha256']
    directory = module.report_directory(prepared, 'p', 's', 'c', raw['analysis_id'])
    snapshot = json.loads((directory / 'analysis_metadata.json').read_text())
    assert snapshot['support_state_ids'] == ['s0', 's1', 's2']
    assert snapshot['canonical_basis_sha256']
