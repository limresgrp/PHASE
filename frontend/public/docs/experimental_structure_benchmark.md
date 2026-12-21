# Experimental Structure Benchmark

## What Question Does This Page Answer?

**Where do my experimental PDBs lie relative to one another on several
Potts-model contrasts, and do global scores hide different local patterns?**

Use **Experimental Structure Benchmark** for an overview of many static,
single-frame structures. Choose PDB-only states and one or more model pairs.
Every PDB is evaluated independently; labels are optional annotations or
optional statistical groups, not inputs to its energy.

## How to Read the Main Results

- **Within-set rank coordinates:** each point is one PDB. Each axis is a different model pair. Rank 0 is the lower-score/A-like end of this selected set; rank 1 is the higher-score/B-like end. A rank is relative, not an activation probability or an absolute classification.
- **Scores table:** shows the actual energy differences and coverage behind the ranks. Prefer common support when comparing structures with missing residues.
- **Local fingerprints / PCoA:** nearby points have similar patterns of local contributions, not necessarily similar global energy or geometric RMSD. PCoA axes are not additional endpoint axes.
- **Global / local differences:** finds PDB pairs that rank similarly overall but differ locally; it is a way to choose comparisons worth investigating.
- **Hotspots:** describes the model contrast/reference discrimination, not automatically the terms explaining why one particular PDB outranks another.
- **Label statistics:** optional tests of your supplied categories, not software-inferred biological labels.

**Start here:** select a result, inspect the rank map and score/coverage table,
then choose an interesting PDB pair for a Comparative Structural Report.
Changing label colors, visibility or priority does not recalculate ranks or
change the analysis cohort. Choosing a different region/support can change ranks.

## How Does This Relate to 3D and Other Pages?

This page's main purpose is a multi-PDB, multi-axis overview, not a unique 3D
color quantity. For a 3D explanation of a particular PDB-pair difference, use
**Comparative Structural Report**. For commitment, frustration or reference
hotspots on one model pair, use **Model-pair analysis**. Those 3D colors encode
different quantities; a red residue is not a universal activation marker.

| Your question | Page |
|---|---|
| Position many static PDBs on several model-pair axes | Experimental Structure Benchmark |
| Explain which regions/residues/interactions distinguish two PDBs | Comparative Structural Report |
| Compare frame distributions and local preference/strain on one model pair | Model-pair analysis |

## Frozen Common Support and Cross Receptor Comparisons

New analyses use **common support** by default: a residue must have a usable
aligned categorical observation in every selected state and every usable frame
of its assigned sample. Interactions require both endpoints on that same fixed
support. Random frame subsampling does not expand support. This is not a
pair-specific intersection, and changing which curves are visible cannot change it.
Choose **Raw** explicitly to use each sample's own observed terms; differing
coverage can then affect scores and interpretation.

Click **Inspect common support** on an existing analysis to open the complete
residue inventory, excluded residues and interaction counts. The popup checks
all saved residue selections in that cluster (such as PIF and Extracellular),
reports how many selected residues are covered, and lists those excluded.
Known substitutions in saved structure-identity snapshots are marked separately.
The inspector concerns the stored support, not an unsaved display-only projection.

**Alignment is not chemical identity.** An aligned Beta2AR residue can be observed
but differ from the A2A reference amino acid. Common support alone neither removes
such substitutions nor validates applying an A2A Potts Hamiltonian to Beta2AR.
Inspect the saved mapping, mutations and descriptor compatibility. The Comparative
Report's mismatch-exclusion view is a separate display projection. Missing or
unusable descriptors must be masked, never treated as observed zeros.

To investigate different supports, create separate analyses with different input
cohorts. Model-pair runs use their selected samples; Comparative Reports use their
selected states. Structure Benchmark lets you choose static states directly, independently
of labels. Optional label-based selection also offers **Advanced: restrict the analyzed cohort**
(at least one state per selected label).
Each analysis freezes its own common support.

Automatic updates suggest only new states that preserve every residue in the
saved support. Extra available residues are fine; missing any previously scored
residue makes the state incompatible with that update. Unknown support must be
built/assigned first. A smaller intersection requires a **new analysis**, not an
automatic update of an existing result. Compact assignment/support metadata are
used where available; legacy artifacts may require reading assignment masks.

Existing model-pair analyses are not silently changed. Rerun older delta-energy,
commitment/frustration or hotspot analyses to persist the new shared-support
masks; the UI identifies legacy per-sample support. Old benchmark/report results
with saved support masks remain inspectable. Saved selections and old results
are not rewritten by inspection.


## Include Newly Added Structures

The web page's **State coverage** panel checks each existing benchmark against
the current system's PDB-only states without loading energy arrays or trajectories.
It lists how many structures are absent and how many are ready to add. Click
**Review & update**, select the missing structures, then **Update with N states**.
**Check** refreshes coverage after building or adding states elsewhere.

States must have exactly one frame. Build descriptors in the System page first;
if no cluster assignment exists, the update job creates one with a single process.
If multiple assigned samples exist for a state, use the new-benchmark dialog to
choose the intended sample instead of silently selecting an arbitrary assignment.

Updating replaces the selected benchmark in place, keeping its ID, name and links.
Computation runs in a separate temporary directory; the old result remains
available until the complete replacement is ready. A failed computation or
publication restores/leaves the previous result. Concurrent stale updates are
rejected. Original structures, model contrasts, annotation snapshot,
hotspot references and analysis settings are retained. For state-tag benchmarks, coverage lists only states matching the chosen label
pair. An explicit update resolves the full current tagged cohort and refreshes its
label snapshot; legacy scheme-based updates retain their original snapshot. Scores, common support, ranks, statistics,
fingerprints and maps are recomputed together: adding structures can change ranks
and common-support scores even for previously included structures.

The job runs in the normal queue with progress and works with one RQ worker.
Its original creation timestamp is preserved and `updated_at` records the update.
No extra analysis entry is added. Previously created duplicate revisions are not
automatically deleted; remove unwanted old entries explicitly.
No model fitting is performed. A stale analysis snapshot or an invalid input is
reported rather than silently dropping states. Coverage checks presence only;
they do not detect a changed PDB/trajectory under an already included state ID.

## Regional Views From Saved Selections

Open an existing benchmark and use **Residue scope → Saved residue selection**.
Selections are loaded from the selected cluster's saved residue selections.
The default **Whole protein** displays the saved result.

Use **Energy terms** to choose **Nodes only**, **Edges only**, or **Nodes + edges**
(default). This also works without a saved residue selection. Nodes use the
stored field contributions; edges use the stored interaction contributions.
Scores, within-PDB ranks, statistics, coverage, local fingerprints and maps are
recomputed using only those terms. Hotspot lists exclude the disabled term type.
The decomposition retains the analysis's zero-sum gauge: it is a diagnostic of
the fitted Hamiltonians, not a direct cluster-frequency similarity measure.
Common support is restricted to the enabled terms. For a fixed region and
interaction policy, node-only and edge-only energies sum to the combined energy
when both component scores are available; ranks are recalculated independently
and are not additive.

For a regional view choose one of two interaction policies:

- **Touching selected residues** (default): include each selected node and every
  edge with at least one selected endpoint, counting each edge only once.
- **Both residues selected**: include selected nodes and only edges wholly
  inside the selection.

The backend reads the original NPZ's per-node/per-edge contributions and
recalculates regional totals, within-PDB ranks, label statistics, coverage QC,
axis relationships, fingerprint normalization/distances, PCoA and global/local
comparisons. No model fitting, descriptor extraction or cluster assignment is
repeated. This works with existing benchmarks that contain stored contributions;
no separate analysis per selection is needed. An empty/unmatched selection is
reported as an error, never silently interpreted as the whole protein.

Missing residues remain absent observations. Common support is the intersection
of available selected terms across the same original structure set. A selection
with no common observations can therefore have unavailable common ranks/maps;
the missing values are not replaced with zeros. Incident edges still require
both endpoints to be observed, even when only one belongs to the selection.
In **Nodes only**, the interaction policy is hidden and has no effect. In
**Edges only**, selecting a region still selects its interactions according to
that policy, but contributes no node energies. If no edges are supported, scores
and maps are unavailable rather than a misleading zero.

Hotspot rankings and cross-axis hotspot comparisons are restricted to the
selected terms, using the full stored rankings rather than filtering only the
original top 100. Their per-term parameter/ensemble scores retain the original
definition and reference ensembles; selecting a region does not refit models or
rebootstrap individual terms.

All displayed ranks are recalculated for the region. They are percentiles
within the selected PDB set, not calibrated MD-endpoint positions or biological
state probabilities. Regional and whole-protein ranks need not agree.

The source NPZ, summaries and metadata are never overwritten. **Download filtered
view (JSON)** exports the derived summaries together with the resolved canonical
residue keys, selection identity, energy-term mode and edge policy. The CSV/JSON/NPZ bundle link
continues to download the **original whole-protein analysis**, explicitly labeled
as such. Saved selection names and numbers refer to the canonical system basis,
which may differ from an individual PDB's numbering.

## Purpose and Scope

Compare supplied experimental/static structures using several Potts-model contrasts and user-authored labels. The output is quantitative evidence only. PHASE does not infer biological meaning, efficacy, activation, allostery, causality or mechanism from the results. Labels are annotations supplied by the scientist, not predictions.

A-like and B-like mean only lower and higher ordering along `E_A - E_B` within the selected structure set. They do not assign biological states. Rank coordinates are not probabilities. Potts scores are in the fitted model's energy units, not experimentally measured free energies.

This is an independent analysis. Existing model-pair, Sampling Explorer, hotspot and other results are not modified.

## Preparation

1. Create a PDB-only state for each experimental structure on the System page (or console), then build descriptors. Missing residues are allowed.
2. Assign these states to the same cluster categorical basis. Previously added states are read through their individual assigned MD sample files, not through the original cluster frame table.
3. Use full or combined Potts models from that cluster. Raw delta correction patches are not full endpoints and are rejected.
4. Select the static/PDB-only states to plot (labels are optional) and one or more ordered contrasts `(model A, model B)`. At least two contrasts are needed for a 2D axis map; three compatible contrasts form a model triangle for the algebra check.

A selected assignment must contain exactly one valid frame. The benchmark never silently selects a trajectory's first frame or averages a trajectory and calls it an experimental structure. Create a separate PDB-only state if necessary. Ordinary unassigned labels (-1) are errors, not masked missing residues. Missing coordinates use the framework's -2 marker.

By default, missing assignments can be generated automatically for descriptor-ready, single-frame states using the existing assignment workflow with one core. This may take time for large clustering models. It does not rebuild missing descriptors or change a trajectory state into a static state. Disable this option to require all assignments in advance. If multiple assignments exist for one state, explicitly select the intended one.

## Web Workflow

Open **Structure benchmark** in the system top navigation. The left sidebar contains the cluster and all existing benchmark results. Click a result to open its dedicated result URL.

Create reusable labels in **System → Labels**. Select one or more labels while
adding a state, or later on **System → States → Edit state labels**. For example a structure may carry both
`Antagonist` and its ligand name `ZMA`.

Click **New benchmark**, select any two or more static/PDB-only states, then
choose model contrasts. Each selected structure is scored and plotted independently
of its labels. Structures can have no tags, multiple tags, or overlapping tags;
this does not exclude them or alter their energies/ranks. **Select all static states**
is available. Common support is computed across the chosen structures.

The optional **Select structures by two labels** mode is a convenience for comparing
two groups and requesting AUC. Only this mode requires two distinct tags, at least
one state per group, and explicit handling of overlapping membership. All matching
states must be single-frame; multi-frame matches are reported, never silently dropped.
The two biological labels are not the two Potts models: every model contrast still
needs models A and B to define its energy-difference axis, and you may add many axes.

Labels are descriptive annotations unless grouping statistics are explicitly requested.
They do not enter the Potts energy calculation. All run parameters are in the overlay.
Jobs run asynchronously and work with one RQ worker.

Membership and all state tags are frozen when the web job is submitted. Editing
labels cannot change queued inputs or saved results. Explicit reruns/updates use
the current tags. Old results and legacy scheme configurations remain readable;
their assignments are not automatically migrated onto states.

Result tabs:

- **Rank maps & scores**: choose any pair of contrasts or generate all unordered axis-pair maps automatically (six maps per page to limit browser load). Coordinates are raw-support or common-support ranks, default common support. By default, color and marker shape encode current state labels independently of statistical grouping. Open **Label colors and marker shapes** to customize each label or reset defaults. Use **Up / Down** to order labels from highest priority (top) to lowest. Each structure uses its highest-priority visible label. Uncheck **Show label** to hide that label: a multi-label structure falls back to its next visible label; a structure with no remaining visible labels is hidden. Truly unlabelled structures have their own grey category and visibility checkbox. All original tags remain in hover details. Colors and shapes stay attached to their label when reordering or hiding, consistently across all maps and PCoA. **Reset label priority and visibility** restores alphabetical priority and shows all labels without changing customized styles. Display hiding never recalculates ranks or changes the analyzed/common-support cohort. Turn off **Color and shape by state label** to restore the submitted analysis groups. These display-only controls apply consistently across rank maps and PCoA, without changing scores, ranks or statistics; custom styles last for the current result view. Tooltips contain identities, labels, raw/common scores, both ranks and node/edge coverage. A full score table is below.
- **Label statistics**: ordinal Spearman and optional two-category AUC, separately for raw and common support.
- **Axis relationships**: complete rank-Spearman and common-score Pearson matrices, plus exact raw-score algebra checks for complete triangles.
- **Local fingerprints / PCoA**: embedding, positive-eigenvalue fractions, negative-eigenvalue mass and both full distance matrices.
- **Global / local differences**: structure-pair scatter and a configurable threshold-selected table. Changing display thresholds does not rewrite the saved analysis.
- **Hotspots**: node and edge rankings and cross-axis top-k comparisons. The page shows the top 100 per kind/axis; downloads contain all rankings.
- **Coverage QC**: coverage associations, common term counts and raw/common rank agreement.

Use the Info button for provenance and parameters, Delete to remove a result, and **Download CSV / JSON / NPZ bundle** for the complete export.

## Console and Python CLI

Open a cluster in `./scripts/phase_console.sh` and choose **Experimental Structure Benchmark**. The interactive workflow defaults to choosing static structures directly, regardless of labels, then asks for model contrasts, hotspot references, fingerprint settings and thresholds. Two-label selection and AUC are optional.

The standalone interactive wrapper is:

```bash
./scripts/experimental_structure_benchmark.sh
```

For unattended reproducible runs:

```bash
python -m phase.scripts.experimental_structure_benchmark \
  --root "$PHASE_DATA_ROOT" --project-id PROJECT --system-id SYSTEM \
  --cluster-id CLUSTER --config benchmark.json --progress
```

Example configuration (replace all IDs):

```json
{
  "name": "Supplied experimental structures",
  "state_label_pair": ["Antagonist", "Agonist"],
  "overlap_policy": "error",
  "contrasts": [
    {"model_a_id": "model_A", "model_b_id": "model_B"},
    {"model_a_id": "model_A", "model_b_id": "model_C"},
    {"model_a_id": "model_B", "model_b_id": "model_C"}
  ],
  "positive_label": "Agonist",
  "negative_label": "Antagonist",
  "best_oriented": false,
  "fingerprint_mode": "standardized",
  "distance": "euclidean",
  "hotspots_mode": "parameter",
  "top_k": 20,
  "global_threshold": 0.15,
  "local_threshold": null,
  "seed": 0
}
```

For label-independent JSON runs, provide `state_ids` and `contrasts` without any label scheme. Full state tags are saved as descriptive annotations.

Use optional `state_label_pair` for automatic membership; do not supply a partial state
list. `state_samples` optionally maps matching state IDs to explicit assignments.
For ensemble hotspots, each contrast can include `reference_a` and `reference_b`
lists of assigned MD samples. Prefer independent held-out references.
Legacy explicit `label_scheme` or `scheme_id` JSON inputs remain accepted for
reproducibility, including ordinal studies, and remain optional; new interactive runs default to direct structure selection.

To replace state labels without running an analysis:

```bash
python -m phase.scripts.offline_system --root "$PHASE_DATA_ROOT" set-labels \
  --project-id PROJECT --system-id SYSTEM --state-id STATE \
  --label Antagonist --label ZMA
```

## Mathematical Definitions

### Scores, Masks and Common Support

Both full endpoint models are put into the same zero-sum gauge, following the existing delta-energy and hotspot convention. A contrast is:

```text
d(x) = E_A(x) - E_B(x)
     = sum_r delta_h_r(x_r) + sum_(r,s) delta_J_rs(x_r,x_s)
```

Use the union of edges from all selected models. An interaction absent from a model is mathematically zero; this is different from an unobserved structural term. Per-structure missing node contributions and edges touching missing nodes remain NaN in the NPZ, never observed zero values. Raw totals sum only the axis's observed terms and always report counts and fractions. An entirely unsupported score is unavailable, not zero.

Common support is fixed globally across all selected structures: a node is supported only if observed in every structure; an edge requires both endpoint nodes in every structure. Each axis sums its fields and its union-of-endpoint-model interactions on this support. Absent couplings on other axes add zero, so the algebra check uses precisely the same structural support. Comparisons across different coverage must be interpreted alongside the common-support variant; raw masked totals are not coverage-corrected estimates of a full structure's energy.

If no common terms remain, raw results and coverage are still exported. Common scores, distances and PCoA are unavailable. Undefined values are not imputed.

### Percentiles and Label Statistics

For the finite scores of each contrast and support variant:

```text
percentile = (average_tie_rank - 1) / (n_finite - 1)
```

A singleton or an all-equal finite set has percentile 0.5. Midrank ties mean the extreme observed groups need not lie exactly at 0 or 1. Percentiles depend on the selected structure set, not on an external calibrated distribution. Adding structures can change them. Do not use rank coordinates in additive energy identities.

Spearman compares score ranks to the explicit ordinal category indices. Report rho, p and n. It measures monotonic ordering, not linearity or effect magnitude. Constant variables produce unavailable coefficients; p is unavailable below three supported observations. The p-values use SciPy's standard asymptotic Spearman implementation, not an exact small-sample/permutation test. Optional BH q-values use two prespecified families: all raw-axis tests, and all common-support-axis tests. Missing p-values are excluded from the correction.

AUC uses only the supplied positive and negative categories; all other labels and unsupported scores are excluded. Higher `E_A - E_B` is always the positive-score direction. Ties receive half credit. AUC below 0.5 is retained, not silently flipped. The optional best-oriented value is `max(AUC, 1-AUC)` and is reported separately. Both group sizes and n are reported. Missing either group makes AUC unavailable. This measures separation of the two supplied groups by the PHASE ordering; it does not validate the labels or imply biological efficacy.

### Axis Redundancy and Algebra

Export the complete pairwise Spearman matrix of common-support ranks and the Pearson matrix of common-support raw scores, including supported sample counts. Related axes are not independent evidence.

When three selected contrasts connect the same three models, account for direction and test:

```text
(E_A-E_B) + (E_B-E_C) - (E_A-E_C) = 0
```

Report maximum and mean absolute residual, n, and a scale-aware floating-point tolerance. Only raw, identical-support scores participate, never ranks. A direction-reversed supplied contrast is handled with the appropriate sign. No residual can be tested when support is absent.

### Hotspots

Reuse `phase.potts.hotspots.contrast_models`, `block_statistics` and `separation_statistics`:

- Parameter mode: alphabet-normalized node RMS and edge Frobenius RMS of zero-sum parameter contrasts, over full model terms (not restricted to the selected structures' common support).
- Ensemble mode: `mean_B(delta term) - mean_A(delta term)` with equal reference-trajectory weighting and the existing within-trajectory block bootstrap. Missing observations are excluded. CIs need the existing minimum block support; a single PDB has a mean but not a reliable narrow CI.

Rank nodes and edges by absolute score. Compare top-k identity overlap, Jaccard, and absolute-score Spearman on shared supported identities. All ties at the kth cutoff are included; actual set size can exceed k. Zero/tied scores do not establish a distinctive ranking. Ensemble hotspot references have their own observation support, separate from the common support of the static fingerprints. Full CI, count and block arrays are retained in the NPZ in ensemble mode. Neither mode predicts causal or mutational consequences.

### Local Fingerprints, Distances and PCoA

For each structure, concatenate node and edge contributions for each axis on the fixed common support. Features record axis and canonical term indices. The default is term-wise z-scoring across the selected structures before concatenating axes (equivalently, independently standardizing the concatenated columns), with population standard deviation (`ddof=0`). Constant/numerically constant columns become zero; means and standard deviations are saved. A raw fingerprint option is also supported. Equal fingerprints do not establish identical atomic coordinates. Axes with more supported terms contribute more features; axis dimensionality is not separately normalized. Redundant axes contribute redundant features; use the redundancy panel to decide which contrasts to include.

Export:

- Correlation distance `1 - Pearson(fingerprint_i, fingerprint_j)`, using the selected raw/standardized fingerprint mode. Constant feature vectors have undefined off-diagonal correlation distances, not arbitrary zero distances.
- Euclidean distance on standardized fingerprints, regardless of the raw-fingerprint display/analysis option.

Classical PCoA double-centers squared distances and diagonalizes the resulting Gram matrix. Save all eigenvalues, up to three positive-axis coordinates, their fractions of **total positive eigenvalue mass**, and the negative eigenvalue mass fraction. Negative eigenvalues can occur with non-Euclidean distances and are reported, not hidden. Axes have arbitrary orientation and no intrinsic physical meaning. A zero-distance embedding is explicitly marked degenerate; a matrix with undefined entries cannot be embedded and is not imputed.

### Global/Local Differences and Coverage QC

For each structure pair, global difference is the RMS difference of common-support rank coordinates across the selected contrasts. Local distance is the selected fingerprint metric. Plot both and list pairs satisfying user-selected `global difference <= threshold` and `local distance >= threshold`. These are numerical filters, not biological classifications.

Coverage QC reports raw-score Spearman associations with node, edge and combined term coverage; raw/common rank agreement; per-structure counts/fractions; and common node/edge counts. A methodological warning is flagged at absolute raw-score/combined-coverage rho >= 0.7, even though this is not a significance test. Inspect sample size and unsupported values. Experimental structures may be related or non-independent, so all reported p/q/AUC values need careful study design and independent validation.

## Parameters

- `fingerprint_mode`: `standardized` (default) or `raw`.
- `distance`: `euclidean` (default) or `correlation`, selecting the PCoA and local-discordance distance.
- `hotspots_mode`: `parameter` (default) or `ensemble`.
- `top_k`: hotspot set-comparison cutoff, default 20, including cutoff ties.
- `block_length`: contiguous assigned frames per hotspot bootstrap block, default 50. Choose based on trajectory correlation and test sensitivity; it is not a physical time interval by itself.
- `bootstrap`: hotspot replicates, default 200; 0 disables intervals, otherwise >=50 (web maximum 5000).
- `seed`: reproducible hotspot bootstrap seed, default 0; axis i uses seed+i. Axis order is part of the configuration.
- `positive_label`, `negative_label`: both absent to disable AUC, or two distinct declared categories. `best_oriented` defaults false.
- `bh`: report the two-family Spearman BH correction, default true; applies only to ordinal labels.
- `global_threshold`: RMS rank threshold in [0,1], default 0.15.
- `local_threshold`: nonnegative local distance threshold; default null uses the 75th percentile of supported off-diagonal distances. Both thresholds can also be changed at visualization time without modifying stored results.
- `assign_missing`: default true, allowing single-core assignment of descriptor-ready single-frame states without a saved assignment.

## Artifacts and Reproducibility

New-benchmark and CLI runs create independent UUID directories. The explicit web
**Review & update** action is different: it replaces the selected analysis under
its existing UUID after successful computation.

```text
clusters/<cluster_id>/analyses/experimental_structure_benchmark/<analysis_id>/
  analysis_metadata.json
  analysis.npz
  summary.json
  statistics.json
  scores.csv
  hotspots.csv
  structure_pairs.csv
  euclidean_distance.csv
  correlation_distance.csv
  rank_spearman_matrix.csv
  common_score_pearson_matrix.csv
  labels.json
  supports.json
  provenance.json
```

Metadata records model SHA256 hashes, assigned sample SHA256 hashes, source PDB hashes where available, state and model IDs/names, the annotation snapshot/revision, support definitions, parameters, seed, PHASE/NumPy/SciPy versions, source commit/dirty flag and analyzer source hash. A clean committed source tree is recommended for reproducibility. Model files are loaded from byte snapshots; sample mutation during reading is rejected.

The NPZ contains assignments, original NaN-masked per-axis term contributions, raw/common scores/ranks, supports, raw/standardized fingerprints, feature mappings and normalization parameters, both distance matrices, correlation matrices, PCoA values, and full hotspot scores/uncertainty arrays. JSON uses null for unavailable values, not numeric zero. The web result endpoint serves compact summaries rather than the full term/fingerprint tensors.

Array conventions (`S` structures, `A` contrasts, `N` residues, `E` global edges, `F` fingerprint features):

- `raw_scores`, `common_scores`, `raw_ranks`, `common_ranks`: `(S, A)`.
- `term_contributions`: `(A, S, N+E)`; nodes first, then edges in `edges: (E,2)` order. Missing observations are NaN, and absent model couplings are zero only where structurally observed.
- `node_observed: (S,N)`, `edge_observed: (S,E)`, `common_support: (N+E,)`, `axis_support: (A,N+E)`.
- `fingerprints_raw`, `fingerprints_standardized`: `(S,F)`; `feature_axis`, `feature_term`, `fingerprint_mean`, `fingerprint_std`: `(F,)`.
- Distance matrices: `(S,S)`; axis correlation matrices: `(A,A)`; PCoA coordinates: `(S,3)` when available, with unused positive dimensions zero-filled and marked through the eigenvalue fractions.
- `hotspot_i_node`, `hotspot_i_edge`: full axis-i score vectors; `hotspot_i_edge_index` maps its local edge order into the global `edges` array. Ensemble `hotspot_i_*` mean, separation, CI, count and block arrays use nodes followed by that axis's local edges, not all global edges.

Atomic publication prevents incomplete artifacts appearing as results. Label-scheme edits/deletion do not change or invalidate saved snapshots. Existing framework cleanup removes a benchmark if a selected state, model, or referenced assignment is deleted; deleting a benchmark removes only its result folder.

## API Overview

State labels: `GET/POST /api/v1/projects/{project}/systems/{system}/labels`
and `PUT /api/v1/projects/{project}/systems/{system}/states/{state}/labels`
with JSON `{"labels": ["Antagonist", "ZMA"]}`. An empty list clears a state's tags.

Benchmark prefix: `/api/v1/projects/{project}/systems/{system}/experimental-benchmarks`.

- `GET /context?cluster_id=...`: models, states (with tags), assignments and reusable label catalog.
- Legacy `label-schemes` endpoints remain available for explicit historical configurations.
- `POST /analyses`: enqueue a benchmark (configuration plus cluster_id).
- `GET /analyses/{analysis_id}?cluster_id=...`: compact saved result summary.
- `GET /analyses/{analysis_id}/download?cluster_id=...`: CSV/JSON/NPZ ZIP bundle.

Listing/deleting results uses the existing generic cluster analysis endpoints with analysis type `experimental_structure_benchmark`. No endpoint edits a stored benchmark.


## Explicit Raw/Common Result Modalities

New benchmarks persist **both** raw and common-support results. The global
**Score support** selector defaults to common support and applies to rank maps,
label statistics, axis correlations, local fingerprints/PCoA and global/local
comparisons together. It does not just recolor a plot. Switching requires no
model fitting, assignment or energy recomputation.

Common support is computed once over every structure in the run. Focusing on a
pair, category or saved residue region never narrows the state scope. Regional
views first use the original structural support, then restrict node/edge terms.
Incident edges retain their observed endpoints outside the selected region.
Adding/removing structures requires a benchmark rebuild and can change both
common scores and within-set ranks.

Raw scores use per-structure observed terms and can reflect differences in
coverage. Raw fingerprints preserve missing features as NaN. Distances requiring
missing features are unavailable; PCoA is unavailable for incomplete distance
matrices. No zeros, pair-specific intersections or imputations are silently
introduced. Scores/ranks/statistics remain available when supported even if raw
local-distance geometry is unavailable.

The parameter/MD-reference hotspot rankings are distinct analyses: they retain
their explicitly documented model/reference support and are not static-state
common-support scores.

Support scope, selected state IDs, mask hashes/counts, PDB/mapping/sample/model
provenance, basis hash and scoring implementation identity are persisted in the
metadata, `supports.json` and NPZ masks. Default distance/pair CSVs describe the
common view; `raw_*.csv` files describe raw-derived geometry. Both variants are
available in the summary and NPZ.

**Rerun existing benchmarks to persist the new explicit support provenance and
consistent raw-derived views.** Legacy results are not modified; their raw view
is disabled with an explanation. Ordinary MD model-pair delta-energy analyses
are unchanged. See [Common-support scoring](common_support.md).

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
