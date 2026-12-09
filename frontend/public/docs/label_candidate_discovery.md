# Label Candidate Discovery

## Purpose

Ask **which local PHASE residue and interaction contributions associate with a
user-supplied experimental label**. Examples include pharmacology, ligand family,
coupling partner, construct, or experimental method. Create reusable tags in **System → Labels**, then assign one or more on
**System → States**, e.g. `Antagonist` and `ZMA`. Comparisons choose two tags
and automatically include every state with either tag. Additional tags are ignored.
A state carrying both selected tags must be corrected or explicitly excluded
(the exclusions are saved); it cannot be counted in both groups. Labels are
user-supplied hypotheses, not automatically verified biology or causal mechanisms.

PHASE contributions are model-score decomposition terms. Candidate importance
denotes structural association with supplied labels and does not establish causality.

No Potts model is fitted, and no energies are recomputed. This analysis reads
persisted experimental-benchmark or Comparative Structural Report decompositions.
Its primary output is interpretable candidates and their limitations, not a
black-box classifier.

## Quick Start

1. Run an experimental-structure benchmark or comparative report for the desired
   structures and model axes. The saved terms must exist before discovery.
2. Open **Label candidates** in the system navigation and click **New analysis**.
3. Select the persisted axes. Use each model pair only once; reversed duplicates
   are rejected. All selected structures must exist in every selected source.
4. Choose state labels A and B. Their states are included automatically (at least
   three states per group, six overall). Create/edit tags on the System page.
5. Inspect group counts and overlapping states. If a matching state is absent
   from a selected source, update that source first; PHASE never drops it silently.
6. Optionally enter matched contexts and independent validation groups. Read the
   distinctions below; these are not interchangeable with biological labels.
7. Run discovery. One ordinary background worker is sufficient. Progress and
   errors appear on the page; the same workflow is available from phase_console.

The source-wide common support is preserved even if discovery selects fewer
structures. Focusing another label pair or filtering rows never expands support,
reruns tests, or changes the multiple-testing family.

## Browsing Saved Comparisons

The top **Label comparison** selector lists every saved label comparison in the
selected cluster, across all discovery runs. You do not need to choose a run
first. It opens the most recent run for that label direction by default.

When several runs contain the same label pair, **Saved run** selects the exact
cohort/setup. Grouping is navigation only: different structures, label schemes,
axes, support masks and statistics are never pooled. Reversing target/reference
remains a separate direction. The current view (for example 3D) stays selected
when switching runs; display filters reset when switching to another run.

**Manage saved runs & source data** keeps individual runs accessible and deletable.
Deleting one does not remove other runs or source analyses. New analysis still
controls whether to compute one comparison, all eligible pairs, or one-vs-rest;
the browser lists only computed comparisons, never invents missing results.

The ranking starts with a compact signed association chart; click a bar or term
for inspection. Long explanations, provenance, downloads and secondary filters
are collapsible. The 3D map prioritizes the viewer, with interpretation and
mutation inventories available on demand.

## Reading the Sign

Each selected PHASE axis is explicitly oriented as `E(model A) - E(model B)`.
For label discovery, **positive means higher contribution in the target label**,
and negative means higher contribution in the reference label.

For example, with an INzma-minus-Theo axis and target inverse agonist:

- A positive term means the inverse-agonist-labelled structures have higher local
  INzma-minus-Theo contributions than the reference-labelled structures.
- This is not automatically an inverse-agonism mechanism, activation signal,
  physical contact strength, or proof that either whole structure is Theo-like.
- Reversing the target/reference reverses the effect sign, not its strength.

## Candidates and the 3D Map

A **candidate** is a node (residue contribution) or edge (interaction contribution)
ranked by its association with the supplied labels on a specific PHASE axis.
A ranked candidate is not automatically statistically significant or a biological
switch. Set Maximum q to require permutation/FDR evidence, and Minimum
|rank-biserial| to require a stronger association. Without a q filter, the map is
exploratory, including terms that do not pass FDR.

Choose a **label comparison** and **one PHASE axis**, then open 3D directly.
No row click is required. All nonzero associations passing the current filters
are shown, independently of ranking table pagination. Optional Top-N limits
reduce clutter without changing the saved analysis or its statistics.

- Red: higher local contribution in the target label; blue: higher in the
  reference label. This is label association, **not** endpoint preference.
- Intensity: absolute rank-biserial (0–1), not energy magnitude or q-value.
- Colored lines: filtered interaction terms, not automatically physical contacts.
- Gray: unselected, zero association or unavailable; not proof of no effect.
- Orange: a sequence mismatch in the **displayed PDB**, relative to the system
  reference. It overrides association color and is not an association score.

By default, orange marks only mutated sites touching a displayed node or either
endpoint of a displayed edge. Choose **All known mutations in displayed PDB** to
also show context-only sites, or **None** to retain association colors. Those
extra mutation markers do not become candidates. Mutations in other structures
do not make the displayed PDB orange. The system reference has no mismatch
relative to itself. PDBs without saved identity information are explicitly marked
unavailable; no mutation is guessed.

Below the viewer, a table shows reference-to-actual substitutions, actual PDB
chain/residue numbering, candidate membership and orange-marker status.
An expandable inventory lists mismatches across the selected comparison's
structures. The ranking table's Mutation badge refers to any structure in the
analysis, not necessarily the currently displayed PDB. Mutation visibility is
separate from the display filter that hides candidate terms touching mismatches;
no energies or statistics are recomputed.

## Automatic Cross-Axis Identification

Open **Automatic** after choosing a label comparison. This reads saved term
statistics across **all axes in that run**, independently of the ordinary Axis
selector. No model fitting, energy recomputation or new background job is needed.

The main output is an unsigned discrimination strength:

```text
strength(term) = median over axes of abs(rank_biserial(term, axis))
```

A sign reversal between two PHASE contrasts does not cancel the strength: both
axes can discriminate the labels while their score orientation differs. This is
not the old signed axis-consistency score, nor an overall preference for one
label. It is conditional on the chosen labels, cohort and model axes, not an
intrinsic/universal property of the residue.

Default automatic criteria:

| Criterion | Default |
| --- | --- |
| Median absolute rank-biserial | at least 0.5 |
| Fraction of axes with absolute rank-biserial at least that threshold | 1.0 (all axes) |
| Consensus BY-adjusted q | at most 0.05 |
| Valid inferential evidence | required on every saved axis |
| Minimum stability / LOO | 0 (optional checks disabled) |

The consensus p-value is the **largest** saved two-sided permutation p-value
across axes. This intersection-union test asks for mean-difference association
on every saved axis, without assuming axes are independent. A missing term,
missing p-value or invalid inferential test contributes p=1 and cannot qualify.
It does not multiply correlated p-values or select only favorable axes.

The consensus p-values receive **Benjamini–Yekutieli (BY)** correction separately
across canonical node terms and canonical edge terms within this label comparison.
BY accommodates arbitrary dependence between tests, at the cost of power.
The correction uses the full term families **before** display filters, and is
not a correction across all label comparisons a user might inspect. Existing
single-axis BH q-values remain unchanged. This is intentionally conservative;
small PDB cohorts may produce zero supported candidates.

**Include strong exploratory candidates** explicitly adds complete terms that
pass strength/recurrence thresholds but fail some evidence criterion. Their
status remains visible; they are not promoted to supported discoveries. There
is no automatic top-k fallback. Positive optional stability/LOO thresholds require
those values on every axis; unavailable evidence does not pass. Those sensitivity
measures are descriptive, not predictive validation or proof against confounding.

### Understanding the Counts

**Terms with strong effects** counts nodes and pairs that exceed the effect-size
threshold on the required axes. Recurrence means agreement across model
contrasts, not recurrence over trajectory frames, time persistence or independent
replication. One term is a residue node or a residue-pair interaction, so 18 terms
do not in general imply 18 distinct residues. The page reports node terms, pair
terms and distinct touched residues separately.

**Terms passing all checks** additionally requires the consensus q and any
optional stability/LOO checks. Zero passing terms does not establish absence of
label separation. The page identifies which check failed, the best adjusted q,
and the best unadjusted all-axis p among the strong terms. Failure counts may
overlap. A q-value of 1 means insufficient evidence under this correction, not a
100% probability that the association is false. A small unadjusted p alone does
not pass the corrected test.

Use **Inspect N strong terms in 3D (exploratory)** to explicitly visualize strong
terms that do not pass all checks. The exploratory warning remains visible.
No threshold is silently relaxed and their supported status does not change.

Use **Highlight in 3D** to show the selected automatic network. Darker **teal**
means stronger unsigned discrimination (0–1); it does not mean antagonist-like,
inverse-agonist-like, A-like or B-like.

By default, **Color residues touched by selected interactions** colors a residue
by the maximum strength among its selected node term and selected incident edge
terms. Thus a relevant interaction is visible on the protein even if its
endpoints do not have individually selected node terms. This is a **display
projection**, not independent evidence for either residue. It does not add terms,
recompute statistics, change q-values, or sum repeated contributions. Hover
identifies the source interaction when an edge supplies the displayed strength.
Disable the option to color only independently selected node terms.

Interaction lines are off by default in the automatic map; enable **Show
interaction lines** to draw the selected pairs. Orange mutation markers retain
their separate PDB-specific meaning and can override teal at mutated sites.
The heatmap shows magnitude per axis; hover reveals signed effects and consensus
q. The JSON download records criteria, per-axis evidence and source provenance.

Only axes already jointly analyzed on this run's input structures are combined.
A one-axis run is explicitly labelled single-axis. To inspect more axes, create
a multi-axis run on the desired structures. Separate runs/cohorts are never
silently pooled. Correlated axes are not independent replication, and automatic
selection remains hypothesis generation rather than causal identification.

Statistical references: [BY FDR and dependence assumptions](https://www.statsmodels.org/stable/generated/statsmodels.stats.multitest.fdrcorrection.html),
[intersection-union testing for co-primary endpoints](https://cloud.r-project.org/web/packages/MKinfer/MKinfer.pdf).

## Inputs and Defaults

| Parameter | Default | Meaning |
| --- | --- | --- |
| `sources` | required | Persisted analysis type, UUID, and zero-based axis index. |
| `state_label_pair` | required in normal UI/console | Two reusable state tags; first is target, second reference. All members are selected automatically. |
| `overlap_policy` | `error` | Reject overlapping states; `exclude` explicitly removes and records them. |
| `state_ids` | automatic | All matching states, present in every source; 6–500 states. Partial lists are rejected in tag mode. |
| `comparison_mode` | `single` | `single`, `one_vs_rest`, or `pairwise`. |
| `support_mode` | `common_support` | Fixed supported features. `raw` retains masks; incomplete features are descriptive only. |
| `term_mode` | `both` | `nodes`, `edges`, or `both`. |
| `min_coverage` | 0.8 | Minimum observed fraction for an eligible term; inferential features must additionally be complete on the frozen full input state set. |
| `permutations` | 5000 | Monte Carlo budget, or maximum distinct assignments for exact enumeration. |
| `seed` | 0 | Reproducible permutation, subsampling and random-feature-set seed. |
| `stability_repeats` | 200 | Descriptive elastic-net subsamples; zero disables. |
| `contexts` | none | Optional state-to-matched-context map, such as the same ligand/construct. |
| `restrict_permutations` | false | Preserve label counts within each supplied context when shuffling. Requires every selected state to have a context. |
| `cv_groups` | none | Keep related structures together in held-out checks and stability subsampling. Must cover every selected state if supplied. |
| `module_distance` | 0.4 | Average-linkage threshold on within-axis correlation distance, from 0 to 2. |
| `predictive` | true, eligibility-gated | Enable held-out fixed-k candidate and removal checks when enough independent structures exist. Not a tuned classifier. |
| `annotations` | empty | Optional user literature annotations with exact canonical `residue_key`, `motif`, `source`, and optional http/https `url`. |
| `name` | generated | Human-readable discovery name. |

Sources must use the same canonical residue basis. Labels and source hashes are
snapshotted. Changing labels, state membership, source arrays, or parameters makes
a different deterministic cache entry. Repeating an identical configuration reuses
the existing result. Cosmetic display filters do not make new analyses.

## Sample Size and Permutations

Single-label comparisons require at least **three structures per group**.
Automatic one-vs-rest comparisons require four per group; pairwise mode includes
only pairs with at least three per label. Skipped classes are not fabricated into
valid comparisons. Automatic mode is limited to 28 contrasts per job.

Small samples have coarse permutation resolution. With three vs three structures,
there are only 20 distinct assignments; a two-sided perfect-separation result can
have p = 0.1. Requesting 5000 permutations cannot create more independent evidence.
For six vs four, all 210 assignments are enumerated exactly at the default budget.

The two-sided statistic is the **absolute difference of group means**. It remains
well-defined for zero within-group variance. Exact p-values use all distinct
assignments, including the observed one. Monte Carlo p-values use the conservative
`(exceedances + 1) / (draws + 1)` correction and are never zero.

BH q-values are corrected **separately for each label comparison, PHASE axis and
node/edge family**. Modules form their own per-axis/comparison testing families.
These are exploratory q-values under the stated exchangeability assumptions, not
proof of mechanism. A family q-value does not control discovery across every
label/axis family. Secondary `bh_q_global` values apply BH across all tested term
rows (and, separately, all module rows); they are also exported and shown in term
details. This is an additional multiple-testing scope, not independent-axis
confirmation. Do not combine p-values from correlated PHASE axes.

## Candidate Ranking

The table is ranked by absolute **rank-biserial effect**. It is bounded from -1
to +1, includes ties, and remains defined under perfect separation. Hedges g is
also reported as the small-sample-corrected standardized mean difference.

- Mean difference: target mean minus reference mean in source contribution units.
- Hedges g: pooled-variance standardized difference. It is unavailable when
  within-group variance is zero but group means differ, rather than an invented
  infinite value or zero. Constant identical groups have g = 0.
- Rank-biserial: +1 means every target value exceeds every reference value; -1 is
  the reverse. It does not establish that either distribution is mechanistic.
- Observed fraction: finite observations / comparison structures. Missing values
  never become zero contributions.
- Stability: frequency of a nonzero coefficient among converged descriptive fits.
- Coefficient sign consistency: predominant sign among nonzero coefficients.
- Axis consistency: predominant nonzero mean-difference direction / all eligible
  tested axes, including zero-effect axes in the denominator. It is not an
  independent-evidence count. Signs depend on the saved axis orientations: choose coherently oriented contrasts (for example, a shared model A) before interpreting this number.
- LOO recurrence: fraction of leave-one-structure-out rerankings where the term
  remains in the top 20 nonzero-associated, nonconstant features on its axis.
  This measures ranking sensitivity, not held-out prediction or module recovery.

Filters include axis, node/edge type, q, minimum absolute rank-biserial effect,
observed fraction, module, saved residue selection and sequence mismatches.
Candidate tables are server-paginated (50 rows by default, maximum 200/request).
Click a term for state-wise values, mapped identities and axis-by-axis effects.

Raw support is deliberately conservative: incomplete features retain descriptive
means/effects but have unavailable p/q, stability and predictive estimates. No
imputation, pair-specific support expansion or missing-as-zero classifier is used.

## Modules and Label Matrix

Modules cluster **label-blind state-wise response profiles**, separately per axis,
using correlation distance and average linkage. Constant/incomplete features are
not clustered. To bound memory, each axis uses at most the 1500 highest-variance
eligible profiles; other terms remain in the ranking without a module ID.

The module mean rank-biserial describes direction. Module p/q test the mean
within-feature-standardized profile; this is not a categorical enrichment ratio.
The displayed LOO number is mean member ranking recurrence, not rediscovery of
the same cluster after each omission. Saved-selection overlaps are descriptive.
Spatial compactness is marked unavailable, not inferred from residue numbering.

The label matrix shows top-10 response-module and canonical top-20 candidate-set Jaccard overlap and signed
module associations across label comparisons. Modules are ranked by q then absolute mean effect; these overlap summaries cover all selected axes. Jaccard is symmetric and does not
encode direction or classifier accuracy. Modules share a fixed label-blind
definition across comparisons; they are not recreated to maximize separation.

## Stability and Held-Out Checks

Descriptive stability uses standardized elastic-net logistic regression with
fixed `C=1`, `l1_ratio=0.5`, balanced class weights, and 75% subsampling. Scaling
is fitted within each subsample. If CV groups are supplied, groups are subsampled
together. Nonconverged fits are skipped and counted. At least five structures per
group are needed; grouped stability additionally requires three distinct groups per label. Correlated terms can substitute, so a low individual selection
frequency does not prove lack of relevance.

This release **does not report tuned logistic or Random Forest accuracy**.
Nonlinear models, nested tuning, and a full-pipeline predictive permutation null
are intentionally deferred; no impurity importance, SHAP causality or fabricated
predictive p-value is displayed.

Held-out candidate/removal checks require at least five structures and five
distinct supplied groups per label. Without groups, each structure is assumed
independent and the limitation is explicit. Each fold holds out a full group:

1. Rank candidates using training structures only.
2. Fit feature means, scales and target-oriented signs using training data only.
3. Evaluate fixed k = 1, 3, 5, 10, 20, truncated to the available feature count.
4. Compare candidate-only ordering with 50 random sets matched for node/edge count.
5. Evaluate the original axis ordering before/after removal of the training-fold
   candidates, retaining its training-derived orientation.

Validation uses all eligible complete features, not the currently display-filtered rows. The candidate score averages training-standardized, target-oriented selected
features and centers them on the balanced training-label midpoint. It is not a calibrated probability. AUC and threshold-zero balanced
accuracy are exploratory held-out metrics; selecting the best displayed k would
still be a further selection step. Random-set bands show random-set variability,
not a confidence interval on causality. Removing candidates can increase
performance because effects cancel or features substitute. These are **predictive
contribution checks**, not causal mutation ablations.

## Matched Contexts and Sequence Mismatches

Contexts and CV groups answer different questions:

- Matched context: does the term's direction recur within subsets containing both
  target and reference structures? Context-controlled recurrence is descriptive
  and reports the number of informative contexts.
- Restricted permutation: would the effect survive label reassignments that
  preserve label counts within contexts? If every context has only one label,
  there is no exchangeable contrast and p = 1, not a meaningful positive result.
- CV group: related structures must be held out together. If a group omission
  leaves an invalid training set, predictive checks are unavailable.

Mutations remain included and annotated. Hiding affected rows is a visualization
filter; it does not recompute q-values, modules or predictive checks. Inspect the
actual residue name, chain and author numbering for each structure. Protonation
aliases such as HIE/HIS are not sequence substitutions. Unknown correspondence is
not a confirmed match. User literature annotations require exact canonical keys;
no UniProt or motif significance is inferred from numbering alone.

## Console and Config Files

From phase_console, open a cluster and choose **Label candidate discovery**.
The interactive wrapper is also available directly:

```bash
./scripts/label_candidates.sh
```

It uses the same shared root/project/system/cluster selection as other scripts.
For reproducible advanced runs:

```bash
python -m phase.scripts.label_candidates \
  --root "$PHASE_DATA_ROOT" --project-id PROJECT --system-id SYSTEM \
  --cluster-id CLUSTER_UUID --config candidate_config.json --progress \
  --export /tmp/candidates.zip
```

Example config (replace IDs and provide at least three structures per label):

```json
{
  "sources": [{
    "analysis_type": "experimental_structure_benchmark",
    "analysis_id": "PERSISTED_ANALYSIS_UUID",
    "axis_index": 0
  }],
  "state_label_pair": ["Antagonist", "Inverse agonist"],
  "overlap_policy": "error",
  "support_mode": "common_support",
  "permutations": 5000,
  "stability_repeats": 200,
  "seed": 0,
  "annotations": [{"residue_key": "res_84", "motif": "User motif",
                   "source": "Independent user citation", "url": "https://example.org/paper"}]
}
```

The submitted membership and full state tags are frozen in
`parameters.state_label_snapshot`. Changing tags does not modify old results.
Previously saved analyses remain readable. Legacy explicit `labels`/`scheme_id`
JSON configurations are still supported, but no automatic scheme-to-tag migration
is performed. The source axis selector is based on persisted axes, rather than accepting arbitrary
models whose energies have not yet been evaluated.

## Outputs and Reproducibility

Results are stored under
`clusters/<cluster>/analyses/label_candidate_discovery/<analysis-id>/`:

- `analysis_metadata.json`: configuration, source hashes, scheme snapshot, model/
  sample/state dependencies, implementation hash and software versions.
- `candidate_report.json`: summaries, term statistics, modules, validation
  eligibility, limitations and candidate-set overlap.
- `candidate_summary.json` and internal `term_pages/`: indexed summaries and per-comparison/axis term pages so the webserver never needs to parse the entire ranking for each request.
- `state_feature_matrix.npz`: values, explicit observation mask, canonical keys,
  state IDs, feature IDs and axis indices. Missing values remain NaN.
- `residue_identities.json`: frozen mapped identities and mismatch status.
- `label_summary.csv`, `term_statistics.csv`, `module_statistics.csv`.
- `stability_selection.csv`, `cv_metrics.csv`, `ablation.csv`.
- `permutation_null.csv`: exact/Monte-Carlo null provenance and assignment counts;
  full per-term null points are streamed, not stored.

The ZIP downloads all these files. Existing analyses can be deleted independently
without modifying source benchmarks or label schemes. System cleanup tracks
required model, sample and state dependencies. No new production analysis is run
merely by opening the webpage.

## A2A Regression Case

The specification's curated six inverse-agonist and four neutral-antagonist labels
are included as a numerical regression fixture, not as independently verified
pharmacological ground truth. The persisted INzma-minus-Theo source contains 259
nodes and 842 edges on its frozen 30-structure support. Discovery on the ten
curated structures therefore retains 1101 features and enumerates 210 assignments.
Predictive checks are disabled for the four-structure neutral group. Fab structures
3VG9/3VGA are not silently included in that subset.

## Statistical References

- [SciPy permutation-test conventions](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.permutation_test.html): exact enumeration and conservative randomized p-values.
- [Scikit-learn leakage guidance](https://scikit-learn.org/stable/common_pitfalls.html): fit scaling/selection on training data, not the held-out test set.
- [Grouped validation](https://scikit-learn.org/stable/modules/cross_validation.html): related observations must remain together when evaluating generalization.

Use the trash button next to a label in **System → Labels** to delete it.
After confirmation it is removed from every assigned state as well. Saved
analysis snapshots are unchanged; rerun/update analyses to change their cohort.

## State Labels in Result Views

State tooltips and information tables show **All state labels**, including tags
not used for the selected comparison (for example the ligand name). When current
System metadata are available, these are the state's current tags; saved full-tag
snapshots are a fallback. An empty tag list is shown as None, and unavailable
historical tags as Not recorded. **Analysis group** remains the frozen category
used for colors and statistics. Changing display annotations does not recompute
scores, change group membership, or modify saved results. Existing analyses need
not be rerun just to display additional current tags.
