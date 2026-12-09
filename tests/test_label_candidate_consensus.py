import copy
import numpy as np
import pytest

from phase.analysis.label_candidates import cross_axis_candidates
from phase.analysis.experimental_benchmark import bh_adjust
from phase.workflows.label_candidates import build, analysis_directory, automatic_candidates
from tests.test_label_candidate_workflow import dataset


def rows():
    data = []
    for term, kind, effects, probabilities in [
        ('node:one', 'node', [.9, -.85, .8], [.001, .002, .001]),
        ('node:weak', 'node', [.9, .1, -.05], [.001, .5, .9]),
        ('edge:pair', 'edge', [-.9, .95, -.8], [.03, .03, .03]),
    ]:
        for axis, (effect, p) in enumerate(zip(effects, probabilities)):
            data.append(dict(term_id=term, term_type=kind, axis=axis, rank_biserial=effect,
                permutation_p=p, inference=True, canonical_identity=term,
                keys=['res_2'] if kind == 'node' else ['res_2', 'res_3'],
                residue_indices=[0] if kind == 'node' else [0, 1],
                stability_frequency=.8, loo_recurrence=.9, mutation_states=[], selection_ids=['motif']))
    return data


def test_cross_axis_strength_is_unsigned_and_weak_axes_cannot_be_hidden():
    result = {r['term_id']: r for r in cross_axis_candidates(rows(), [0, 1, 2])}
    strong = result['node:one']
    assert strong['qualified'] and strong['discrimination_score'] == .85
    assert strong['combined_p'] == .002 and strong['supporting_axes'] == 3
    assert not result['node:weak']['qualified']
    assert result['node:weak']['combined_p'] == .9
    assert result['edge:pair']['qualified']  # Separate node and edge families.
    probabilities = [result[t]['combined_p'] for t in ['node:one', 'node:weak']]
    np.testing.assert_allclose([result[t]['consensus_q'] for t in ['node:one', 'node:weak']],
                               np.minimum(1, bh_adjust(probabilities) * 1.5))
    flipped = rows()
    for row in flipped:
        row['rank_biserial'] *= -1
    inverse = {r['term_id']: r for r in cross_axis_candidates(flipped, [2, 1, 0])}
    for term in result:
        for field in ['discrimination_score', 'combined_p', 'consensus_q', 'qualified']:
            assert result[term][field] == inverse[term][field]


def test_missing_axis_or_invalid_inference_never_becomes_positive_evidence():
    data = [r for r in rows() if r['term_id'] == 'node:one']
    for incomplete in [data[:2], [dict(r, inference=False) if r['axis'] == 1 else r for r in data]]:
        result = cross_axis_candidates(incomplete, [0, 1, 2])[0]
        assert not result['complete'] and not result['qualified'] and not result['strength_pass']
        assert result['combined_p'] == 1
    single = cross_axis_candidates(data[:1], [0])[0]
    assert single['qualified'] and single['total_axes'] == 1
    assert cross_axis_candidates([], [0]) == []
    with pytest.raises(ValueError):
        cross_axis_candidates(data, [0], min_effect=float('nan'))


def test_optional_stability_checks_require_available_evidence_and_thresholds_are_not_fdr_families():
    data = rows()
    result = {r['term_id']: r for r in cross_axis_candidates(data, [0, 1, 2], min_stability=.9)}
    assert result['node:one']['strength_pass'] and not result['node:one']['qualified']
    assert result['node:one']['consensus_q'] < .05
    missing = copy.deepcopy(data)
    missing[0]['stability_frequency'] = None
    assert not cross_axis_candidates(missing[:3], [0, 1, 2], min_stability=.1)[0]['qualified']
    assert cross_axis_candidates(missing[:3], [0, 1, 2])[0]['qualified']


def test_workflow_reuses_saved_results_and_separates_exploration_from_supported_terms(dataset):
    store, config, _ = dataset
    meta = build(store, 'p', 's', 'c', **config)
    directory = analysis_directory(store, 'p', 's', 'c', meta['analysis_id'])
    before = (directory / 'candidate_report.json').read_bytes()
    supported = automatic_candidates(directory, 'comparison-0')
    assert supported['single_axis'] and supported['supported_count'] == 0
    assert supported['source_analysis_id'] == meta['analysis_id']
    assert len(supported['automatic_implementation_sha256']) == 64
    exploratory = automatic_candidates(directory, 'comparison-0', exploratory=True)
    assert exploratory['total'] > 0 and all(not r['qualified'] for r in exploratory['terms'])
    diagnostics = exploratory['diagnostics']
    assert diagnostics['failures']['consensus_q'] == exploratory['strong_count']
    assert diagnostics['failures']['stability'] == diagnostics['failures']['loo'] == 0
    assert diagnostics['strong_node_count'] + diagnostics['strong_edge_count'] == exploratory['strong_count']
    assert diagnostics['strong_residue_count'] == len({k for r in exploratory['terms'] for k in r['keys']})
    assert all('consensus_q' in r['evidence_failures'] for r in exploratory['terms'])
    assert exploratory['mutations']['s0']
    all_terms = automatic_candidates(directory, 'comparison-0', max_q=1, min_effect=0)
    only_nodes = automatic_candidates(directory, 'comparison-0', max_q=1, min_effect=0, term_type='node')
    assert all_terms['correction_families'] == only_nodes['correction_families']
    qvalues = {r['term_id']: r['consensus_q'] for r in all_terms['terms']}
    assert all(r['consensus_q'] == qvalues[r['term_id']] for r in only_nodes['terms'])
    assert automatic_candidates(directory, 'comparison-0', exploratory=True, exclude_mutations=True)['total'] == 0
    assert (directory / 'candidate_report.json').read_bytes() == before
