# Comparative Structural Report

## Purpose and Scope

Compare two or more mapped PDB-only PHASE states along one fitted model-pair
contrast and ask which saved residue regions account for their score differences.
Open **Comparative report** in the system navigation or from **Model-pair analysis**.
Choose **New report**, then states, model A and B, and saved residue selections.

Phases 1 and 2 provide global/region comparisons, shared support, caching,
plots, QC, reproducible template explanations, residue/edge drill-down, 3D
visualization, state-by-region fingerprints and downloadable reports. Existing
Phase 1 reports work without recomputing model energies.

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
- **Scored terms:** nodes + edges by default; nodes only or edges only are also supported. Each region contains its selected nodes
  and every model-union edge touching at least one selected node. Each edge is
  counted once within a region. Disjoint residue sets can still overlap in edges.
- **Support mode:** `common_support` (default) fixes one intersection over every
  selected state. `raw` uses each state's own observed terms; raw totals can
  therefore reflect different coverage. API/CLI accept explicit assigned `state_samples` if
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
  "support_mode": "common_support",
  "term_mode": "both"
}
```

Outputs live under
`clusters/<cluster_id>/analyses/comparative_structural_report/<analysis_id>/`:
metadata, selected-state/selection snapshots, `report_summary.json`, `analysis.npz`,
global/selection score CSVs, pairwise differences, contributions, coverage and
overlap CSVs. The NPZ retains masked local terms and selection masks for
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


## Residue and Edge Drill-Down

Select a comparison in **Pair focus**, then click a region in **Largest
selected-region differences**, or use the drill-down region selector. Each row
shows its source term, destination term and their signed difference. Residue
identities use the **system canonical reference**, not necessarily the numbering
of the PDB currently displayed. The existing structural mapping connects these
identities to the selected structure.

In common-support mode, only the mask fixed across **all states in the original report**
is used. A term missing in a third state remains excluded even if both displayed
states have it. Excluded terms are listed separately with available source and
destination values; missing values are shown as unavailable, never an observed
zero. The full node and edge changes sum to the selected-region change (up to
floating-point roundoff). A component with no supported terms is unavailable.

**Nodes + edges / nodes only / edges only**, minimum absolute change and top terms
per type control the displayed rows and 3D network only. They never change the
stored score, support or full-region totals. Top terms are ranked by absolute
change, separately for nodes and edges, with a maximum of 500 per type.

### 3D View

Click **Open 3D view** in the drill-down panel. Mol* initializes only when
requested. Choose a system reference or state PDB using the viewer's reference
selector. Structures are loaded as an opaque gray cartoon using the existing
canonical residue mapping; absent coordinates are skipped and counted.

- Red: negative destination-minus-source change, **toward model A**.
- Blue: positive change, **toward model B**.
- Pale: small or zero change; gray: not selected/excluded/unmapped.
- Edges connect mapped C-alpha coordinates and use the same signed color scale.

The saturation value is the maximum absolute change among currently displayed
terms. The viewer states this value explicitly; filtering can change saturation.
These colors describe **changes between structures**, not a structure's absolute
A/B affinity or biological activation. Click a table identity to focus a residue
(for edges, the first endpoint); hover a residue or edge for its signed change.
No confidence intervals are inferred for these single-frame differences.

## State-by-Region Fingerprints

The **State × region** heatmap shows absolute regional `E(A) - E(B)` for each
state, on the original common support. It is distinct from the pairwise region
heatmap, which shows destination-minus-source changes. All state pages share
one zero-centered color scale; up to 40 states are displayed per page. Blank
cells have no supported terms. Region size affects magnitude, and overlapping
regions are not additive. Use the pairwise heatmap to compare how a region
changes, rather than interpreting absolute scores as calibrated free energies.

## Downloads and Offline Export

**Download complete report (ZIP)** includes the original NPZ, summary, metadata,
state/selection snapshots, all report CSVs and an interpretation README. It does
not generate an exhaustive state-pair-by-term CSV tensor, which could grow very
large. `analysis.npz` preserves the complete numeric decomposition instead.

**Download report + focused residue/edge CSVs** adds:

- `focused_decomposition.json`, identifying source, destination and region;
- `residue_contributions.csv` and `edge_contributions.csv`, with canonical
  identities, source/destination values, signed changes and support flags.

The focused CSVs include excluded terms with empty difference fields, not zeros.
They contain **all region terms**, not just the top terms visible in the UI.
Reports are exported from persisted artifacts; no model fitting or scoring runs.

The same exporter works offline, including for reports created from the console:

```bash
python -m phase.scripts.potts_comparative_report \
  --root "$PHASE_DATA_ROOT" --project-id PROJECT --system-id SYSTEM \
  --cluster-id CLUSTER --analysis-id REPORT_UUID --export report.zip
```

To include a focused decomposition, add all three:

```bash
--source-state STATE_A --destination-state STATE_B --selection-id REGION_ID
```

You can also append `--export report.zip` when building a report with `--config`
or `--interactive`. Saved report regions are snapshots: editing/deleting the
original saved selection does not alter an existing report or its export.


## Explicit Support Modalities

The new-report dialog and console now ask for **Score support** and **Scored
terms** independently. Defaults are `common_support` and `both`; terms can also
be `nodes` or `edges`. A live preview in the web dialog shows supported/total
nodes and edges for the complete state list. Where assignments do not yet exist,
it is explicitly labeled a mapping-based upper bound; the worker freezes actual
support after assignments are available.

Support is part of the numerical report configuration, not a display filter.
Selecting raw or changing the scored term mode creates a separate report, reusing
cached masked decompositions. Every score, rank, regional heatmap and pairwise
change uses that report's selected support. The drill-down's display filters
still change only which terms are shown.

Raw mode exposes per-state coverage, raw/node/edge totals and coverage warnings.
If a term exists in only one of a focused pair, its local difference is missing,
not a difference from zero. Drill-down separately reports source-only and
destination-only observed totals and their unmatched-coverage change. Thus the
raw total difference can include both paired local changes and changing coverage.
An entirely unsupported component/region remains unavailable.

Metadata includes `support_mode`, `support_scope`, `support_state_ids`, structural
common counts, mask hash, model/sample/PDB/mapping provenance, canonical-basis
hash, scoring/support-implementation hashes and a derived configuration hash.
The NPZ stores observation masks, support node/edge masks, the effective scoring
mask and full masked terms. Exports preserve all of these.

**Existing reports remain unchanged. Rerun comparative reports to obtain the new
support snapshots/configuration and to enable raw support.** No Potts refit is
needed; valid decomposition caches are reused. See [Common-support scoring](common_support.md).
