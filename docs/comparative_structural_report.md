# Comparative Structural Report

## Purpose and Scope

Compare two or more mapped PDB-only PHASE states along one fitted model-pair
contrast and ask which saved residue regions account for their score differences.
Open **Comparative report** in the system navigation or from **Model-pair analysis**.
Choose **New report**, then states, model A and B, and saved residue selections.

This is Phase 1 of `TODO.md`: global/region comparisons, shared support, caching,
plots, QC and reproducible template explanations. Residue/edge drill-down, 3D
rendering, interactive downloads, state-by-selection heatmaps and optional
clustering are later milestones. Numerical outputs are already saved for offline
use. Existing structure/selection tools remain available from the page.

PHASE contributions are model-score decomposition terms, not calibrated free
energies. They do not establish causal mechanisms or classify biological states.
The report displays this caveat, not just this documentation.

## Inputs

- **States:** at least two distinct states from the same system and cluster.
  Use PDB-only states with exactly one assigned frame and usable canonical mapping.
  A single-frame state can have missing residues; these remain masked.
- **Axis:** two different full/combined Potts models, not raw delta patches.
  Their canonical ordering and categorical alphabets must match the cluster.
- **Selections:** one or more compatible saved residue selections for this cluster.
  Create custom selections or OR-block combinations in **Structures & selections**.
  The report snapshots their definitions and resolved canonical keys; it does not
  introduce another selection language or infer named biological motifs.
- **Include interactions:** default on. Each region contains its selected nodes
  and every model-union edge touching at least one selected node. Each edge is
  counted once within a region. Disjoint residue sets can still overlap in edges.
- **Support mode:** Phase 1 supports `common_support` only. Raw partial scores are
  not silently substituted. API/CLI accept explicit assigned `state_samples` if
  a state has several assignments; the web shortcut otherwise reports ambiguity.

Build descriptors first. Missing cluster assignments can be generated in the
same background job using one process. No new Hamiltonian is fitted. States with
missing/changed structural correspondence or unusable assignments fail explicitly.

## Scores and Signs

The underlying score retains the existing zero-sum-gauge definition:

```text
score(state) = E_model_A(state) - E_model_B(state)
change(source, destination) = score(destination) - score(source)
```

A positive change moves toward lower relative energy under model B; negative
moves toward A. Neither sign automatically means activation. Raw scores are not
probabilities, free energies, or calibrated positions between MD endpoints.

All selected structures use the intersection of finite observed node and edge
terms. Regions restrict this same common support. Missing residues and their
incident edges are NaN in stored decompositions, not observed zero contributions.
A region with no common supported terms is unavailable, not a zero change.
Adding structures can shrink common support and change every score/rank.

The optional displayed rank is the within-selected-set percentile of the global
score, with ties assigned their mean rank. Regional changes explain raw score
changes, not rank differences. Ranks are not additive.

## Reading the Report

- **Global score plot/table:** one score and rank per structure.
- **Global difference matrix:** row is source, column is destination; values are
  column minus row. The matrix is antisymmetric, not a distance metric.
- **Region-change heatmap:** rows are regions and columns are unordered state
  pairs oriented in selection order. A centered red/white/blue scale shows
  negative/zero/positive change, respectively.
- **Pair focus:** choose a pair to inspect its global bar, region bars, table and
  explanation. Large sets use the matrix/two state selectors instead of an O(N²)
  dropdown; pair heatmaps are paginated at 60 columns.
- **Largest changes:** regions are sorted by absolute signed score change.
  Positive and negative changes can cancel in the global total.
- **Coverage and overlap QC:** observed/total node and edge counts, common counts,
  and explicit shared terms. Less than 80% observed coverage is flagged. This is
  a QC heuristic, not a statistical significance test or error bar.

Percentages are always labelled **share of absolute selected-set change**:

```text
abs(region change) / sum(abs(change) over the selected regions)
```

They are not fractions of the whole-protein difference. Overlapping selections
can count the same term several times across regions. The report records
`overlap=true` and warns against an exhaustive decomposition claim. A zero
denominator gives unavailable percentages, not fabricated zeros. API/CLI can
declare a partition, but it is accepted only if every enabled canonical term is
covered exactly once, including incident edges.

Explanations are deterministic templates over numerical results, not LLM output.
They identify the largest positive/negative region changes and warn about overlap,
non-exhaustive selections and poor/missing support. They make no causal claims.

## Jobs and Caching

Requests use the standard RQ job/polling/progress interface, including warm-cache
requests. One worker is sufficient: assignment and missing decomposition work run
inside the same job, never nested jobs waiting for another worker.

Each state/model-pair decomposition is cached independently of selected regions
or other selected states. Cache keys include model and sample byte hashes,
canonical basis, source PDB/mapping provenance and scoring implementation hashes.
Changing selections or common-support scope only reruns inexpensive aggregation.
Changing model weights, assignments or source structure invalidates the relevant
entry. Existing experimental-benchmark terms are reused when their model/sample
hashes and categorical basis match, including reversed-axis sign handling.
Legacy energy files without adequate provenance are not trusted as caches.

No score is recomputed separately for every region. Metadata records each
dependency as `computed`, `cache`, or `benchmark:<analysis_id>`.

## Console and Files

Choose **Comparative Structural Report** in a `phase_console.sh` cluster menu, or:

```bash
./scripts/potts_comparative_report.sh
python -m phase.scripts.potts_comparative_report \
  --root "$PHASE_DATA_ROOT" --project-id PROJECT --system-id SYSTEM \
  --cluster-id CLUSTER --config report.json --progress
```

Example configuration:

```json
{
  "state_ids": ["STATE_1", "STATE_2", "STATE_3"],
  "axis": {"model_a_id": "MODEL_A", "model_b_id": "MODEL_B"},
  "selection_ids": ["PIF_SELECTION_ID", "NPXXY_SELECTION_ID"],
  "include_edges": true,
  "score_mode": "common_support"
}
```

Outputs live under
`clusters/<cluster_id>/analyses/comparative_structural_report/<analysis_id>/`:
metadata, selected-state/selection snapshots, `report_summary.json`, `analysis.npz`,
global/selection score CSVs, pairwise differences, contributions, coverage and
overlap CSVs. The NPZ retains masked local terms and selection masks for later
drill-down without a second scoring calculation. Reports are published only when
all files are complete. Normal health cleanup tracks referenced states/models/MD
samples. Snapshots do not depend on saved selections continuing to exist.

## Regression Example

The fixed fixture in `tests/fixtures/comparative_theophylline.*` contains the
Production INzma/Theo decomposition for 5MZJ, 8PWN and 8A2O and seven saved regions.
Benchmark terms were independently cross-checked against separately persisted
delta-energy components. Expected common-support global scores are approximately
50.15526831, 43.06558157, and 59.32682559, respectively; ascending order is
8PWN, 5MZJ, 8A2O. These values are a regression fixture, not frontend conclusions
or a biological interpretation. The fixture records source IDs/model hashes.
