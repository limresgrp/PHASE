import itertools
import numpy as np
import pytest
from scipy.stats import mannwhitneyu

from phase.analysis.label_candidates import (effects, permutation_design, permutation_p, compute_candidates,
                                             discover_modules, stability_selection, held_out_ablation)
from phase.analysis.experimental_benchmark import bh_adjust


def fixture(n=6):
    rng = np.random.default_rng(42)
    y = np.arange(n) >= n // 2
    X = rng.normal(size=(n, 5))
    X[:, 0] += 5 * y
    X[:, 1] -= 4 * y
    X[:, 4] = 0
    features = [dict(feature_id=f'f{i}', axis=0, term_id=f'term{i}', term_type='node' if i < 3 else 'edge', keys=[f'res_{i}']) for i in range(5)]
    states = [f's{i}' for i in range(n)]
    return X, features, states, dict(zip(states, np.where(y, 'target', 'reference'))), y


def compute(n=6, **options):
    X, features, states, labels, _ = fixture(n)
    return compute_candidates(X, features, states, labels, comparisons=[dict(target='target', reference='reference')],
                              stability_repeats=options.pop('stability_repeats', 0), predictive=options.pop('predictive', False), **options)


def test_effect_sign_ties_and_small_sample_correction():
    X, _, _, _, y = fixture()
    stats = effects(X, y)
    assert stats['rank_biserial'][0] == 1 and stats['rank_biserial'][1] == -1
    assert stats['rank_biserial'][4] == 0 and stats['hedges_g'][4] == 0
    for j in range(X.shape[1]):
        u = mannwhitneyu(X[y, j], X[~y, j]).statistic
        assert stats['rank_biserial'][j] == pytest.approx(2 * u / 9 - 1)
    stats = effects(np.array([[1], [1], [2], [2.]]), np.array([False, False, True, True]))
    assert np.isnan(stats['hedges_g'][0])  # not fabricated infinite or zero effect
    assert stats['rank_biserial'][0] == 1


def test_exact_permutation_uses_all_distinct_assignments_and_correct_p():
    X, _, _, _, y = fixture()
    design, exact, possible = permutation_design(y, 5000, np.random.default_rng(0))
    assert exact and possible == 20 and len(design) == 20
    p = permutation_p(X, y, design, exact)
    assert p[0] == pytest.approx(.1)
    assert p[-1] == 1
    random, exact, _ = permutation_design(y, 5, np.random.default_rng(0))
    assert not exact and np.all(random.sum(axis=1) == 3)
    assert np.all(permutation_p(X, y, random, exact) >= 1 / 6)


def test_counts_deterministic_results_and_bh_node_edge_families():
    first = compute()
    assert first == compute()
    comparison = first['comparisons'][0]
    assert comparison['n_target'] == 3 and comparison['n_reference'] == 3
    assert comparison['permutation_method'] == 'exact'
    np.testing.assert_allclose([r['bh_q_global'] for r in first['terms']],
                               bh_adjust([r['permutation_p'] for r in first['terms']]))
    for kind in ['node', 'edge']:
        rows = [r for r in first['terms'] if r['term_type'] == kind]
        np.testing.assert_allclose([r['bh_q'] for r in rows], bh_adjust([r['permutation_p'] for r in rows]))
    assert first['terms'][0]['feature_id'] == 'f0'
    assert first['terms'][3]['term_type'] == 'edge'


def test_raw_missing_features_are_descriptive_never_zero_imputed():
    X, features, states, labels, y = fixture(8)
    X[0, 0] = np.nan
    result = compute_candidates(X, features, states, labels, comparisons=[dict(target='target')], stability_repeats=0, predictive=False)
    row = result['terms'][0]
    assert row['support_count'] == 7 and row['observed_fraction'] == .875
    assert row['permutation_p'] is None and row['bh_q'] is None and not row['inference']
    with pytest.raises(ValueError, match='missing'):
        permutation_p(X, y, np.array([y]), True)
    assert np.isnan(X[0, 0])


def test_matched_permutations_have_no_power_when_context_and_label_are_confounded():
    X, features, states, labels, y = fixture()
    contexts = {state: labels[state] for state in states}
    result = compute_candidates(X, features, states, labels, comparisons=[dict(target='target')], contexts=contexts,
                                restrict_permutations=True, stability_repeats=0, predictive=False)
    assert result['comparisons'][0]['possible_assignments'] == 1
    assert all(row['permutation_p'] == 1 for row in result['terms'])
    contexts = {state: str(i % 3) for i, state in enumerate(states)}
    result = compute_candidates(X, features, states, labels, comparisons=[dict(target='target')], contexts=contexts,
                                restrict_permutations=True, stability_repeats=0, predictive=False)
    assert result['comparisons'][0]['possible_assignments'] == 8
    assert result['terms'][0]['matched_context_count'] == 3
    assert result['terms'][0]['context_controlled_recurrence'] == 1


def test_source_wide_support_and_modules_do_not_change_with_label_pair_focus():
    X, features, states, labels, _ = fixture(9)
    labels = dict(zip(states, ['A'] * 3 + ['B'] * 3 + ['C'] * 3))
    X[-1, 0] = np.nan  # absent outside A/B still prevents inference on the frozen global basis
    result = compute_candidates(X, features, states, labels, comparisons=[dict(target='A', reference='B'), dict(target='A', reference='C')], stability_repeats=0, predictive=False)
    rows = [row for row in result['terms'] if row['feature_id'] == 'f0']
    assert all(not row['inference'] for row in rows)
    first, modules = discover_modules(X, features)
    assert (first, modules) == discover_modules(X, features)
    overlap = np.asarray(result['candidate_set_jaccard'])
    np.testing.assert_allclose(overlap, overlap.T)


def test_stability_and_leave_one_out_are_reproducible_but_not_accuracy():
    X, features, states, labels, y = fixture(10)
    a = stability_selection(X, y, 4, 11)
    b = stability_selection(X, y, 4, 11)
    assert a[0] == b[0]
    for key in a[1]:
        np.testing.assert_allclose(a[1][key], b[1][key], equal_nan=True)
    result = compute(10, stability_repeats=3)
    assert all(0 <= row['loo_recurrence'] <= 1 for row in result['terms'])
    assert 'descriptive' in result['comparisons'][0]['stability'][0]['status']
    assert compute()['comparisons'][0]['stability'][0]['completed'] == 0


def test_held_out_ablation_random_matches_and_group_eligibility():
    X, features, _, _, y = fixture(10)
    rows, status = held_out_ablation(X, y, features, 0, random_sets=5)
    assert status['folds'] == 10
    assert rows and rows[0]['random_sets'] == 5
    assert all(0 <= r['auc_candidate'] <= 1 for r in rows)
    assert (rows, status) == held_out_ablation(X, y, features, 0, random_sets=5)
    rows, status = held_out_ablation(X, y, features, 0, groups=['related'] * 10, random_sets=5)
    assert not rows and 'disabled' in status['status']


def test_axis_consistency_counts_zero_directions_and_never_combines_p_values():
    X, features, states, labels, _ = fixture()
    second = [{**f, 'axis': 1, 'feature_id': f"axis1-{f['feature_id']}"} for f in features]
    result = compute_candidates(np.c_[X, np.zeros_like(X)], features + second, states, labels,
        comparisons=[dict(target='target')], stability_repeats=0, predictive=False)
    assert result['terms'][0]['axis_consistency'] == .5
    assert result['terms'][0]['tested_axes'] == 2


def test_validation_rejects_small_or_unmapped_context_cohorts():
    with pytest.raises(ValueError, match='3 states'):
        compute(4)
    with pytest.raises(ValueError, match='context'):
        compute(restrict_permutations=True)


def test_curated_a2a_real_data_regression_uses_exact_small_cohort_null():
    from pathlib import Path
    import json
    root = Path(__file__).parent / 'fixtures'
    meta = json.loads((root / 'label_candidates_a2a.json').read_text())
    with np.load(root / 'label_candidates_a2a.npz', allow_pickle=False) as fixture:
        X = fixture['values']; labels = dict(zip(fixture['state_names'].tolist(), fixture['labels'].tolist()))
        features = [dict(feature_id=f'f{i}', term_id=term, term_type=kind, axis=0, keys=[term])
                    for i, (term, kind) in enumerate(zip(fixture['term_ids'].tolist(), fixture['term_types'].tolist()))]
    result = compute_candidates(X, features, list(labels), labels,
        comparisons=[dict(target='inverse agonist', reference='neutral antagonist')], stability_repeats=0, predictive=True)
    assert X.shape == (10, 1101) and meta['n_nodes'] == 259 and meta['n_edges'] == 842
    assert result['comparisons'][0]['n_target'] == 6 and result['comparisons'][0]['n_reference'] == 4
    assert result['comparisons'][0]['permutations'] == 210
    assert result['comparisons'][0]['permutation_method'] == 'exact'
    assert not result['ablation']  # four neutral structures are insufficient for predictive checks
    assert all(r['bh_q'] is not None for r in result['terms'])
