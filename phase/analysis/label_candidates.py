"""Label-associated candidates from persisted PHASE terms, never model fitting."""
import itertools
import math
import warnings

import numpy as np
from scipy.cluster.hierarchy import linkage, fcluster
from scipy.spatial.distance import pdist
from scipy.stats import rankdata

from phase.analysis.experimental_benchmark import bh_adjust, clean_json

DISCLAIMER = ('PHASE contributions are model-score decomposition terms. Candidate importance denotes '
              'structural association with supplied labels and does not establish causality.')


def cross_axis_candidates(rows, axes, min_effect=.5, min_recurrence=1., max_q=.05,
                          min_stability=0., min_loo=0.):
    """Unsigned recurrence; max-p intersection-union test, then dependence-safe BY.

    The null is that at least one saved axis has no association. Missing tests
    contribute p=1, never evidence. Display thresholds do not change FDR families.
    """
    if not axes or len(set(axes)) != len(axes) or any(not np.isfinite(v) or not 0 <= v <= 1 for v in
                       [min_effect, min_recurrence, max_q, min_stability, min_loo]):
        raise ValueError('Choose axes and thresholds between zero and one.')
    grouped = {}
    for row in rows:
        grouped.setdefault(row['term_id'], {})[row['axis']] = row
    candidates = []
    for term_id, by_axis in grouped.items():
        first = next(iter(by_axis.values()))
        details = []
        for axis in axes:
            row = by_axis.get(axis, {})
            effect = row.get('rank_biserial')
            probability = row.get('permutation_p')
            valid = bool(row.get('inference')) and probability is not None and np.isfinite(probability)
            details.append(dict(axis=axis, effect=effect, permutation_p=probability,
                valid=valid, stability=row.get('stability_frequency'), loo=row.get('loo_recurrence')))
        magnitudes = [abs(d['effect']) for d in details if d['effect'] is not None and np.isfinite(d['effect'])]
        tested = sum(d['valid'] for d in details)
        complete = tested == len(axes) and len(magnitudes) == len(axes)
        supporting = sum(d['effect'] is not None and abs(d['effect']) >= min_effect for d in details)
        stability = [d['stability'] for d in details if d['stability'] is not None]
        loo = [d['loo'] for d in details if d['loo'] is not None]
        stability_pass = not min_stability or len(stability) == len(axes) and min(stability) >= min_stability
        loo_pass = not min_loo or len(loo) == len(axes) and min(loo) >= min_loo
        score = float(np.median(magnitudes)) if magnitudes else None
        strength_pass = complete and score >= min_effect and supporting / len(axes) >= min_recurrence
        candidate = {key: first.get(key) for key in ['canonical_identity', 'term_type', 'residue_indices', 'keys']}
        candidate.update(term_id=term_id, feature_id=f'consensus:{term_id}', discrimination_score=score,
            worst_axis_effect=min(magnitudes) if magnitudes and complete else None,
            supporting_axes=supporting, tested_axes=tested, total_axes=len(axes), recurrence=supporting / len(axes),
            complete=complete, strength_pass=bool(strength_pass), stability_pass=bool(stability_pass), loo_pass=bool(loo_pass),
            minimum_stability=min(stability) if len(stability) == len(axes) else None,
            minimum_loo=min(loo) if len(loo) == len(axes) else None, axis_effects=details,
            combined_p=max(d['permutation_p'] if d['valid'] else 1. for d in details),
            mutation_states=sorted({sid for row in by_axis.values() for sid in row.get('mutation_states', [])}),
            selection_ids=sorted({sid for row in by_axis.values() for sid in row.get('selection_ids', [])}))
        candidates.append(candidate)
    for kind in ['node', 'edge']:
        family = [r for r in candidates if r['term_type'] == kind]
        harmonic = sum(1 / i for i in range(1, len(family) + 1))
        for row, qvalue in zip(family, bh_adjust([r['combined_p'] for r in family])):
            row['consensus_q'] = min(1., float(qvalue) * harmonic)
            row['qualified'] = bool(row['strength_pass'] and row['stability_pass'] and row['loo_pass'] and row['consensus_q'] <= max_q)
            row['evidence_failures'] = ([reason for reason, failed in [
                ('incomplete_axis_evidence', not row['complete']),
                ('effect_strength', row['discrimination_score'] is None or row['discrimination_score'] < min_effect),
                ('axis_recurrence', row['recurrence'] < min_recurrence),
                ('consensus_q', row['consensus_q'] > max_q),
                ('stability', not row['stability_pass']), ('loo', not row['loo_pass'])] if failed])
            row['status'] = ('supported across saved axes' if row['qualified'] else
                'incomplete evidence' if not row['complete'] else
                'strong but not fully supported' if row['strength_pass'] else 'below effect/recurrence thresholds')
    candidates.sort(key=lambda row: (not row['qualified'], -(row['discrimination_score'] or 0), row['consensus_q'], row['term_id']))
    return clean_json(candidates)


def effects(X, y):
    """Positive is target minus reference; missing measurements remain missing."""
    X = np.asarray(X, float)
    y = np.asarray(y, bool)
    groups = [X[y], X[~y]]
    counts = [np.isfinite(group).sum(axis=0) for group in groups]
    means, variances = [], []
    for group, count in zip(groups, counts):
        total = np.where(np.isfinite(group), group, 0).sum(axis=0)
        mean = np.divide(total, count, out=np.full(X.shape[1], np.nan), where=count > 0)
        squares = np.where(np.isfinite(group), (group - mean) ** 2, 0).sum(axis=0)
        variance = np.divide(squares, count - 1, out=np.full(X.shape[1], np.nan), where=count > 1)
        means.append(mean); variances.append(variance)
    a, b = counts
    df = a + b - 2
    variance = np.divide((a - 1) * variances[0] + (b - 1) * variances[1], df,
                         out=np.full(X.shape[1], np.nan), where=df > 0)
    difference = means[0] - means[1]
    d = np.divide(difference, np.sqrt(variance), out=np.full(X.shape[1], np.nan), where=variance > 1e-24)
    d[(variance <= 1e-24) & (difference == 0)] = 0
    correction = np.divide(3., 4 * df - 1, out=np.full(X.shape[1], np.nan), where=df > 1)
    g = (1 - correction) * d
    ranks = rankdata(X, axis=0, nan_policy='omit')
    u = np.nansum(ranks[y], axis=0) - a * (a + 1) / 2
    rbc = np.divide(2 * u, a * b, out=np.full(X.shape[1], np.nan), where=(a * b) > 0) - 1
    return dict(mean_target=means[0], mean_reference=means[1], mean_difference=difference,
                hedges_g=g, rank_biserial=rbc, n_target=a, n_reference=b)


def permutation_design(y, count, rng, blocks=None):
    """Enumerate distinct assignments when feasible, otherwise sample fixed sizes."""
    y = np.asarray(y, bool)
    groups = [np.arange(len(y))] if blocks is None else [np.flatnonzero(np.asarray(blocks) == block) for block in sorted(set(blocks))]
    sizes = [int(y[group].sum()) for group in groups]
    possible = math.prod(math.comb(len(group), size) for group, size in zip(groups, sizes))
    if possible <= count:
        choices = [itertools.combinations(group, size) for group, size in zip(groups, sizes)]
        assignments = []
        for parts in itertools.product(*choices):
            mask = np.zeros(len(y), bool)
            mask[list(itertools.chain.from_iterable(parts))] = True
            assignments.append(mask)
        return np.asarray(assignments), True, possible
    assignments = np.zeros((count, len(y)), bool)
    for row in assignments:
        for group, size in zip(groups, sizes):
            row[rng.choice(group, size, replace=False)] = True
    return assignments, False, possible


def permutation_p(X, y, design, exact):
    """Two-sided absolute mean difference; batch dot products, not Python term loops."""
    X = np.asarray(X, float)
    if not np.isfinite(X).all():
        raise ValueError('Permutation inference requires complete features; missing values are not zero.')
    observed = np.abs(X[y].mean(axis=0) - X[~y].mean(axis=0))
    exceed = np.zeros(X.shape[1], int)
    for start in range(0, len(design), 128):
        batch = design[start:start + 128].astype(float)
        weights = batch / batch.sum(axis=1, keepdims=True) - (1 - batch) / (1 - batch).sum(axis=1, keepdims=True)
        null = np.abs(weights @ X)
        exceed += (null >= observed - 1e-12 * np.maximum(1, observed)).sum(axis=0)
    return (exceed + (not exact)) / (len(design) + (not exact))


def ranking(X, y):
    values = effects(X, y)
    # RBC is finite for ties and perfectly separated zero-variance groups; g may not be.
    return np.lexsort((np.arange(X.shape[1]), -np.nan_to_num(np.abs(values['mean_difference'])),
                       -np.nan_to_num(np.abs(values['rank_biserial']))))


def stability_selection(X, y, repeats, seed, groups=None):
    """Descriptive elastic-net subsampling, not a predictive accuracy estimate."""
    from sklearn.exceptions import ConvergenceWarning
    from sklearn.linear_model import LogisticRegression
    from sklearn.preprocessing import StandardScaler
    p = X.shape[1]
    output = dict(status='disabled: at least 5 structures per group and complete features are required', completed=0)
    if not repeats:
        return dict(status='disabled by user (zero repeats)', completed=0), {}
    if min(np.bincount(y.astype(int), minlength=2)) < 5 or not p:
        return output, {}
    if groups is not None and min(len(set(np.asarray(groups)[y == label])) for label in (False, True)) < 3:
        return dict(status='disabled: descriptive grouped stability needs 3 independent groups per label', completed=0), {}
    rng = np.random.default_rng(seed)
    coefficients, ranks = [], []
    nonconverged = 0
    groups = np.asarray(groups) if groups is not None else None
    for repetition in range(repeats):
        if groups is None:
            indices = np.concatenate([rng.choice(np.flatnonzero(y == label), max(2, math.ceil((y == label).sum() * .75)), replace=False) for label in (False, True)])
        else:
            unique = sorted(set(groups))
            selected = rng.choice(unique, max(1, math.ceil(len(unique) * .75)), replace=False)
            indices = np.flatnonzero(np.isin(groups, selected))
            if min(np.bincount(y[indices].astype(int), minlength=2)) < 2:
                continue
        train = StandardScaler().fit_transform(X[indices])
        model = LogisticRegression(penalty='elasticnet', solver='saga', l1_ratio=.5, C=1.,
                                   class_weight='balanced', max_iter=3000, random_state=(seed + repetition) % (2**32 - 1))
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter('always', ConvergenceWarning)
            model.fit(train, y[indices])
        if any(issubclass(item.category, ConvergenceWarning) for item in caught):
            nonconverged += 1
            continue
        coef = model.coef_[0]
        coefficients.append(coef)
        ranks.append(np.where(np.abs(coef) > 1e-8, rankdata(-np.abs(coef), method='min'), np.nan))
    if not coefficients:
        return dict(status='unavailable: no converged subsample fits', completed=0), {}
    coef = np.asarray(coefficients)
    selected = np.abs(coef) > 1e-8
    count = selected.sum(axis=0)
    frequency = count / len(coef)
    sign = np.divide(np.maximum((coef > 1e-8).sum(axis=0), (coef < -1e-8).sum(axis=0)), count,
                     out=np.full(p, np.nan), where=count > 0)
    medians = [float(np.median(np.asarray(ranks)[:, i][selected[:, i]])) if count[i] else np.nan for i in range(p)]
    return dict(status='descriptive stability; fixed C=1, l1_ratio=0.5; correlated terms may substitute',
                completed=len(coef), requested=repeats, skipped_nonconverged=nonconverged,
                skipped_invalid_group_split=repeats - len(coef) - nonconverged, grouped=groups is not None), dict(
        stability_frequency=frequency, median_abs_coefficient=np.median(np.abs(coef), axis=0),
        coefficient_sign_consistency=sign, median_selected_rank=np.asarray(medians))


def discover_modules(X, features, distance=.4, cap=1500):
    """Label-blind within-axis correlation modules, no missing-value imputation."""
    membership, modules = {}, []
    for axis in sorted({f['axis'] for f in features}):
        columns = [i for i, f in enumerate(features) if f['axis'] == axis and np.isfinite(X[:, i]).all() and np.std(X[:, i]) > 1e-12]
        columns = sorted(columns, key=lambda i: (-float(np.var(X[:, i])), i))[:cap]
        if not columns:
            continue
        profiles = X[:, columns].T
        if len(columns) == 1:
            labels = [1]
        else:
            distances = np.clip(pdist(profiles, metric='correlation'), 0, 2)
            labels = fcluster(linkage(distances, method='average'), t=distance, criterion='distance')
        for cluster in sorted(set(labels)):
            indices = [index for index, label in zip(columns, labels) if label == cluster]
            identifier = f'axis{axis}-module{cluster}'
            for index in indices:
                membership[index] = identifier
            keys = sorted({key for i in indices for key in features[i]['keys']})
            modules.append(dict(module_id=identifier, axis=axis, feature_indices=indices, residue_keys=keys,
                                term_count=len(indices), node_count=sum(features[i]['term_type'] == 'node' for i in indices),
                                edge_count=sum(features[i]['term_type'] == 'edge' for i in indices), spatial_compactness=None))
    return membership, modules


def held_out_ablation(X, y, features, seed, groups=None, random_sets=50):
    """Training-only fixed-k ranking; random sets match node/edge feature counts."""
    from sklearn.metrics import roc_auc_score, balanced_accuracy_score
    grouped = groups is not None
    groups = np.asarray(groups if grouped else np.arange(len(y)).astype(str))
    distinct = [len(set(groups[y == label])) for label in (False, True)]
    if min(np.bincount(y.astype(int), minlength=2)) < 5 or min(distinct) < 5 or not X.shape[1]:
        return [], dict(status='disabled: need 5 structures and 5 independent groups per label', folds=0)
    kinds = np.array([f['term_type'] for f in features])
    rng = np.random.default_rng(seed)
    ks = sorted({min(k, X.shape[1]) for k in [1, 3, 5, 10, 20]})
    predictions = {k: {key: np.full(len(y), np.nan) for key in ['full', 'removed', 'candidate']} for k in ks}
    random_predictions = {k: np.full((random_sets, len(y)), np.nan) for k in ks}
    completed = 0
    for group in sorted(set(groups)):
        test = np.flatnonzero(groups == group); train = np.flatnonzero(groups != group)
        if min(np.bincount(y[train].astype(int), minlength=2)) < 2:
            continue
        completed += 1
        mean, std = X[train].mean(axis=0), X[train].std(axis=0)
        std = np.where(std > 1e-12, std, 1)
        train_z, test_z = (X[train] - mean) / std, (X[test] - mean) / std
        ordering = ranking(train_z, y[train])
        signs = np.sign(effects(train_z, y[train])['mean_difference'])
        full_train = X[train].sum(axis=1)
        full_mean, full_std = full_train.mean(), max(float(full_train.std()), 1e-12)
        orientation = np.sign(full_train[y[train]].mean() - full_train[~y[train]].mean())
        for k in ks:
            chosen = ordering[:k]
            predictions[k]['full'][test] = orientation * (X[test].sum(axis=1) - full_mean) / full_std
            remaining = np.ones(X.shape[1], bool); remaining[chosen] = False
            residual_train = X[train][:, remaining].sum(axis=1)
            predictions[k]['removed'][test] = orientation * (X[test][:, remaining].sum(axis=1) - residual_train.mean()) / full_std
            train_score = (train_z[:, chosen] * signs[chosen]).mean(axis=1)
            midpoint = .5 * (train_score[y[train]].mean() + train_score[~y[train]].mean())
            predictions[k]['candidate'][test] = (test_z[:, chosen] * signs[chosen]).mean(axis=1) - midpoint
            for draw in range(random_sets):
                matched = np.concatenate([rng.choice(np.flatnonzero(kinds == kind), int((kinds[chosen] == kind).sum()), replace=False) for kind in ['node', 'edge']])
                train_score = (train_z[:, matched] * signs[matched]).mean(axis=1)
                midpoint = .5 * (train_score[y[train]].mean() + train_score[~y[train]].mean())
                random_predictions[k][draw, test] = (test_z[:, matched] * signs[matched]).mean(axis=1) - midpoint
    if any(not np.isfinite(predictions[k]['full']).all() for k in ks):
        return [], dict(status='unavailable: some held-out groups lack a valid two-class training split', folds=completed)
    rows = []
    for k in ks:
        values = predictions[k]
        random_auc = np.array([roc_auc_score(y, row) for row in random_predictions[k]])
        rows.append(dict(k=k, auc_full=roc_auc_score(y, values['full']), auc_after_removal=roc_auc_score(y, values['removed']),
                         auc_candidate=roc_auc_score(y, values['candidate']), random_auc_mean=random_auc.mean(),
                         random_auc_median=np.median(random_auc),
                         random_auc_low=np.quantile(random_auc, .025), random_auc_high=np.quantile(random_auc, .975),
                         balanced_accuracy_candidate=balanced_accuracy_score(y, values['candidate'] > 0),
                         random_sets=random_sets, folds=completed))
    return clean_json(rows), dict(status='held-out fixed-k ranking score, not a tuned classifier; exploratory, no full-pipeline predictive p-value',
                                  folds=completed, grouped=grouped)


def compute_candidates(X, features, state_ids, labels, *, comparisons, permutations=5000, seed=0,
                       stability_repeats=200, min_coverage=.8, contexts=None, restrict_permutations=False,
                       cv_groups=None, module_distance=.4, predictive=True, progress=None):
    X = np.asarray(X, float)
    if X.shape != (len(state_ids), len(features)) or np.isinf(X).any():
        raise ValueError('Invalid state-feature matrix.')
    if not 0 <= min_coverage <= 1 or not 1 <= permutations <= 100000 or not 0 <= stability_repeats <= 1000 or not 0 <= module_distance <= 2 or seed < 0:
        raise ValueError('Invalid coverage, permutation count or stability repeats.')
    if restrict_permutations and (not contexts or not all(contexts.get(state) for state in state_ids)):
        raise ValueError('Restricted permutations require a context for every selected state.')
    if cv_groups and not all(cv_groups.get(state) for state in state_ids):
        raise ValueError('CV groups must cover every selected state.')
    membership, modules = discover_modules(X, features, module_distance)
    results, all_rows, module_rows, ablations, nulls = [], [], [], [], []
    for index, comparison in enumerate(comparisons):
        target, reference = comparison['target'], comparison.get('reference')
        selected = [i for i, state in enumerate(state_ids) if labels[state] == target or reference is None or labels[state] == reference]
        selected_ids = [state_ids[i] for i in selected]
        y = np.array([labels[state] == target for state in selected_ids])
        if min(np.bincount(y.astype(int), minlength=2)) < 3:
            raise ValueError(f'{target} vs {reference or "rest"}: at least 3 states per group are required.')
        identifier = f'comparison-{index}'
        if progress:
            progress(f'{target} vs {reference or "rest"}: permutations and stability', index, len(comparisons))
        values = X[selected]
        observed = np.isfinite(values).sum(axis=0)
        complete = np.isfinite(X).all(axis=0)  # frozen across ALL input states, not the focused labels
        stats = effects(values, y)
        enough = (stats['n_target'] >= 3) & (stats['n_reference'] >= 3) & (observed / len(y) >= min_coverage)
        inference = complete & enough
        blocks = [contexts[state] for state in selected_ids] if restrict_permutations else None
        design, exact, possible = permutation_design(y, permutations, np.random.default_rng(seed + index), blocks)
        p = np.full(len(features), np.nan)
        if inference.any():
            p[inference] = permutation_p(values[:, inference], y, design, exact)
        q = np.full(len(features), np.nan)
        for axis, kind in sorted({(f['axis'], f['term_type']) for f in features}):
            family = np.array([f['axis'] == axis and f['term_type'] == kind for f in features]) & inference
            if family.any():
                q[family] = bh_adjust(p[family])
        loo = np.zeros(len(features), int)
        for left in range(len(y)):
            keep = np.arange(len(y)) != left
            for axis in sorted({f['axis'] for f in features}):
                cols = np.flatnonzero(inference & np.array([f['axis'] == axis for f in features]))
                if len(cols):
                    fold_values = values[keep][:, cols]
                    informative = (np.std(fold_values, axis=0) > 1e-12) & (np.abs(effects(fold_values, y[keep])['rank_biserial']) > 0)
                    eligible = cols[informative]
                    if len(eligible):
                        loo[eligible[ranking(values[keep][:, eligible], y[keep])[:20]]] += 1
        stable = {}; stable_status = []
        for axis in sorted({f['axis'] for f in features}):
            cols = np.flatnonzero(inference & np.array([f['axis'] == axis for f in features]))
            status, estimates = stability_selection(values[:, cols], y, stability_repeats, seed + index,
                [cv_groups[state] for state in selected_ids] if cv_groups else None)
            stable_status.append(dict(axis=axis, **status))
            for local, column in enumerate(cols):
                stable[column] = {key: value[local] for key, value in estimates.items()}
            if predictive:
                rows, validation = held_out_ablation(values[:, cols], y, [features[col] for col in cols], seed + index,
                    [cv_groups[state] for state in selected_ids] if cv_groups else None)
                ablations.extend(dict(comparison_id=identifier, axis=axis, **row) for row in rows)
                stable_status[-1]['predictive_validation'] = validation
        for column, feature in enumerate(features):
            context_directions = []
            if contexts:
                for context in sorted(set(contexts.get(state, '') for state in selected_ids) - {''}):
                    subset = np.array([contexts.get(state) == context for state in selected_ids])
                    if (subset & y).any() and (subset & ~y).any():
                        diff = effects(values[subset, column:column + 1], y[subset])['mean_difference'][0]
                        if np.isfinite(diff):
                            context_directions.append(np.sign(diff) == np.sign(stats['mean_difference'][column]))
            all_rows.append(dict(comparison_id=identifier, **feature, **{key: array[column] for key, array in stats.items()},
                permutation_p=p[column], bh_q=q[column], support_count=observed[column], observed_fraction=observed[column] / len(y),
                inference=bool(inference[column]), status='tested' if inference[column] else 'descriptive only: incomplete/insufficient support',
                module_id=membership.get(column), loo_recurrence=loo[column] / len(y) if inference[column] else None,
                matched_context_count=len(context_directions), context_controlled_recurrence=np.mean(context_directions) if context_directions else None,
                **stable.get(column, {})))
        profiles, this_module_rows = [], []
        for module in modules:
            cols = module['feature_indices']
            z = values[:, cols]
            z = (z - z.mean(axis=0)) / np.maximum(z.std(axis=0), 1e-12)
            module_profile = z.mean(axis=1, keepdims=True)
            module_effect = effects(module_profile, y)
            this_module_rows.append(dict(comparison_id=identifier, **module,
                mean_effect=float(np.mean(stats['rank_biserial'][cols])),
                mean_difference=module_effect['mean_difference'][0],
                loo_recurrence=float(np.mean(loo[cols] / len(y)))))
            profiles.append(module_profile[:, 0])
        if profiles:
            probabilities = permutation_p(np.column_stack(profiles), y, design, exact)
            for row, probability in zip(this_module_rows, probabilities):
                row['permutation_p'] = probability
            module_rows.extend(this_module_rows)
        results.append(dict(comparison_id=identifier, target=target, reference=reference or 'All other labels',
            n_target=int(y.sum()), n_reference=int((~y).sum()), state_ids=selected_ids,
            permutation_method='exact' if exact else 'Monte Carlo (+1 correction)', permutations=len(design), possible_assignments=possible,
            permutation_scope='within contexts' if blocks is not None else 'unrestricted; assumes exchangeable structures',
            exchangeability_warning='No label reassignment is possible within the supplied contexts; p=1 is uninformative.' if possible == 1 else None,
            stability=stable_status))
        nulls.append(dict(comparison_id=identifier, requested=permutations, used=len(design), exact=exact, possible_assignments=possible,
                          null='absolute target-reference mean difference; streamed null, no per-term null-point storage'))
    for comparison in results:
        for axis in sorted({f['axis'] for f in features}):
            rows = [r for r in module_rows if r['comparison_id'] == comparison['comparison_id'] and r['axis'] == axis]
            for row, qvalue in zip(rows, bh_adjust([r['permutation_p'] for r in rows])):
                row['bh_q'] = qvalue
        term_groups = {}
        for row in all_rows:
            if row['comparison_id'] == comparison['comparison_id']:
                term_groups.setdefault(row['term_id'], []).append(row)
        for rows in term_groups.values():
            tested = [r for r in rows if r['inference']]
            signs = [np.sign(r['mean_difference']) for r in tested]
            consistency = max(signs.count(1), signs.count(-1)) / len(tested) if tested else None
            for row in rows:
                row['axis_consistency'] = consistency; row['tested_axes'] = len(tested)
        for module in module_rows:
            if module['comparison_id'] == comparison['comparison_id']:
                members = [r for r in all_rows if r['comparison_id'] == comparison['comparison_id'] and r['module_id'] == module['module_id'] and r['axis_consistency'] is not None]
                module['axis_consistency'] = float(np.mean([r['axis_consistency'] for r in members])) if members else None
    for row, qvalue in zip(all_rows, bh_adjust([r['permutation_p'] for r in all_rows])):
        row['bh_q_global'] = qvalue
    for row, qvalue in zip(module_rows, bh_adjust([r['permutation_p'] for r in module_rows])):
        row['bh_q_global'] = qvalue
    sets = {}
    for comparison in results:
        chosen = set()
        for row in sorted([row for row in all_rows if row['comparison_id'] == comparison['comparison_id'] and row['inference'] and abs(row['rank_biserial']) > 0], key=lambda x: -abs(x['rank_biserial'])):
            chosen.add(row['term_id'])
            if len(chosen) == 20:
                break
        sets[comparison['comparison_id']] = chosen
    overlap = [[len(sets[a['comparison_id']] & sets[b['comparison_id']]) / max(1, len(sets[a['comparison_id']] | sets[b['comparison_id']])) for b in results] for a in results]
    module_sets = {comparison['comparison_id']: {r['module_id'] for r in sorted(
        [r for r in module_rows if r['comparison_id'] == comparison['comparison_id'] and abs(r['mean_effect']) > 0],
        key=lambda r: (r['bh_q'], -abs(r['mean_effect']), r['module_id']))[:10]} for comparison in results}
    module_overlap = [[len(module_sets[a['comparison_id']] & module_sets[b['comparison_id']]) /
                       max(1, len(module_sets[a['comparison_id']] | module_sets[b['comparison_id']])) for b in results] for a in results]
    return clean_json(dict(comparisons=results, terms=all_rows, modules=module_rows, ablation=ablations,
        permutation_null=nulls, candidate_set_jaccard=overlap, module_set_jaccard=module_overlap, disclaimer=DISCLAIMER,
        testing_family='BH separately per comparison, axis and node/edge family; modules form separate per-axis families',
        ranking='absolute rank-biserial effect; Hedges g also reported; zero within-group variance can make g undefined',
        module_method='Label-blind average linkage, correlation distance, separate per axis; at most 1500 highest-variance complete nonconstant terms per axis',
        warnings=['p >> n: exploratory associations, not causal mechanisms.',
            'Repeated structures/ligands/constructs are not independent evidence; specify contexts and CV groups.',
            'Different axes are correlated; their p-values are not combined.',
            'Family q-values do not control selection across every label/axis family; optional global term/module BH values are also exported.',
            'LOO recurrence is ranking sensitivity, not held-out predictive accuracy.',
            'No nonlinear classifier or tuned logistic predictive accuracy is reported in this release.']))
