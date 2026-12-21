# Comparative Structural Report

## What Question Does This Page Answer?

**Why do two selected PDBs receive different scores on a model-pair axis,
and which regions, residues and interactions account for that difference?**

Use **Comparative Structural Report** after spotting an interesting structural
comparison, for example in the Structure Benchmark. Choose model endpoints,
static states and saved residue selections (regions or microswitches). The
report scores those structures and decomposes their differences; it does not
need to refit the Potts models or require a benchmark result first.

## How to Read This Page

There are TWO different pairs: **models A/B define the axis**; **First/Second
PDBs define the comparison**. The focused change is always:

`change = [E(A) - E(B)] for Second - [E(A) - E(B)] for First`

- **Positive / blue:** that region or term pushes Second toward the higher-score, relatively B-like direction compared with First.
- **Negative / red:** it pushes Second toward the lower-score, relatively A-like direction compared with First.
- **Near zero:** little net difference for this term; opposing contributions can cancel in a regional total.
- **Unavailable:** insufficient supported observations; this is not a measured zero.

**Start here:** choose First and Second, read the named directional explanation,
then inspect regional bars and the largest residue/interaction changes. Swapping
the structures reverses the signs, but does not swap models A and B.

## What Does Its 3D View Show?

The report maps the selected comparison's local changes onto a loaded structure.
It shows **where Second differs from First on the chosen model-score axis**, not
an absolute A/B label for that PDB, and not commitment or frustration.
Read the active metric and legend: red/blue in a difference view concern the
Second-minus-First comparison. Optional orange markers flag sequence mismatches
relative to the reference and override score colors; orange is not a large
energy contribution. Inspect mutation details and common-support coverage.

| Your question | Page |
|---|---|
| Explain a focused PDB-pair difference in named regions and local terms | Comparative Structural Report |
| Find interesting PDB pairs across several score axes | Experimental Structure Benchmark |
| Inspect trajectory distributions, commitment, frustration or reference hotspots | Model-pair analysis |

This report explains a model-score difference. It does not establish that a
residue caused the difference, predicts a mutation effect, or proves activation.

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
selected states. Structure Benchmark selects static states directly, with optional label-based
grouping and an optional restricted cohort (at least one state per chosen label).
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


## Read the Page in One Minute

1. **Look at the whole-protein overview.** Each point is one structure. Higher
   means a higher PHASE score, not a higher probability of activation.
2. **Choose First and Second structures.** The page subtracts First from Second.
   Their order stays exactly as selected. **Swap structures** reverses every
   focused signed difference without rerunning the analysis.
3. **Look at regional bars.** Large bars identify regions where these structures
   differ most along the selected model contrast. Click a region in the table
   for its residue and interaction breakdown.
4. **Read both original terms.** The residue/pair tables show each structure's
   contribution alongside the difference. Open 3D to locate those residues.
5. **Check coverage and overlap.** Missing terms and shared regional terms can
   limit interpretation; the QC tables explain both.

### Two Different Pairs: Models Versus Structures

**Model A and Model B** define the scoring axis. Every structure has a score:

`S(structure) = E(model A, structure) - E(model B, structure)`

**First structure and Second structure** are the two structures you compare.
They do not rename or swap the model endpoints. All difference plots use:

`change = S(Second structure) - S(First structure)`

For example, First has score 10 and Second has score 13:

| Change | Color | Plain meaning |
|---|---|---|
| +3 | Blue | Second has the higher score: a relative shift toward model B. |
| -3 after swapping | Red | The new Second has the lower score: a relative shift toward model A. |
| 0 | Neutral | Equal scores on the terms being compared. |
| unavailable | Blank / excluded | No supported comparison; this is not an observed zero. |

**Positive/blue does not mean the First structure is more B-like.** It means
Second has a higher score than First. Nor does it automatically classify either
structure as model A/B-like or active/inactive. These are model-score differences,
not calibrated free energies. Their zero is not a biological dividing line.

Score and rank are also different: **score** is the computed model-pair number;
**rank** is its relative position among finite scores in this report (0 = lowest,
1 = highest, with ties averaged). Difference plots show score changes, not rank
changes. Changing report membership/support can change ranks.

### What Does a Positive Microswitch Result Mean?

There are **two model endpoints** and **two structures**. Keep their roles separate:

| Entity | Role |
|---|---|
| Model A / Model B | Define the score axis, for example inactive-trained / active-trained models. |
| PDB 1 / PDB 2 | The two structures being scored and compared on that axis. |

For a selected region or microswitch, the result is:

`[E_A(PDB 2, region) - E_B(PDB 2, region)] - [E_A(PDB 1, region) - E_B(PDB 1, region)]`

**Positive:** this region contributes toward making **PDB 2 more B-like relative
to PDB 1**. **Negative:** it contributes toward making **PDB 2 more A-like relative
to PDB 1**. The page substitutes your actual model, structure and region names
into this sentence, including table interpretations, hovers and 3D labels.

For example:

- A +3 regional contribution pushes the PDB 2 versus PDB 1 comparison toward B.
- A -2 contribution from another region pushes that same comparison toward A.
- Neither result says PDB 2 is absolutely B-like or A-like. Both structures can
  be on the same side of the score axis; these contributions explain their
  **difference**, not an absolute label.

“More like” is shorthand for **relative ordering on this selected model-score
axis**. It is not a separately measured 3D/RMSD similarity, an activation
probability, or evidence that this microswitch caused a structural transition.
Regional scores include the enabled residue terms and interactions touching the
selection; positive does not necessarily mean every residue in the region has a
positive individual contribution. Opposing terms can cancel.

The page's regional interpretation column gives the conclusion directly. Swapping
PDB 1 and PDB 2 reverses the sign **and** rewrites the sentence for the new order.
The endpoint model identities do not swap with the PDBs.

### What Each Graph Shows

| Graph | How to read it |
|---|---|
| Whole-protein score | One point per structure; read the score on the vertical axis. Hover for its within-set rank. |
| Pairwise score-change matrix | Choose First from the **row**, Second from the **column**. The cell is column minus row. Click to focus that exact order. The opposite cell has the opposite sign. |
| Whole-protein change bar | One bar: the focused Second score minus First score. |
| Regional change bars | One bar per region, ranked by absolute change. Blue = Second higher; red = Second lower. Opposite signs can cancel. |
| Regional changes across all pairs | Expand this overview when needed. Each column has its own printed First → Second order. Swapping the focused pair does **not** reverse all these columns. |
| Residue/interaction bars | The same focused difference, broken into individual terms. Hover for First term, Second term and their difference. |
| Regional scores, one structure per row | **Not a difference graph.** Each cell is one structure's regional score S. Blue means S > 0 and red S < 0; this is not an absolute biological classification. |

The focused plot titles/captions state the subtraction order. Hover individual
points, bars or cells for the names and exact values. Color intensity measures
magnitude; different plots need not have the same numerical scale. The all-pair
regional heatmap keeps a fixed scale across its pages. Blank cells mean missing
support, not a small or zero value.

### What Does "Identity" Mean in Residue Tables?

The old heading **Identity** has been replaced by **Residue** or **Residue pair**.
It was an identifier, **not** sequence-identity percentage or a similarity score.

- `TYR_193` means tyrosine at residue 193 in the system's canonical reference.
- `TYR_193 - LEU_194` identifies an interaction between those two residues.
- Uploaded PDB numbering can differ. The saved structural mapping connects the
  reference identity to the atoms shown in 3D.
- **First / Second term** are contributions to E(A) − E(B) in the named
  structures. They are not cluster IDs, probabilities or within-set ranks.
- **Second − first** is the difference of those two terms. In raw mode, one-sided
  observations are shown separately rather than inventing a zero counterpart.

For example, a residue term of 2 in First and 5 in Second gives change +3 (blue).
The term contributes to making Second higher-scoring relative to First; it does
not by itself establish the preference of the whole structure.

### How to Read Coverage and Overlap QC

**Coverage asks: how much can actually be scored from this structure?**

- A **node** is a residue term; an **edge** is an interaction term. An interaction
  needs both residues to be available.
- **Observed / total** counts available terms out of the enabled model terms in
  that region. `3/5 (60%)` means two residue terms are missing/unusable. A term
  type disabled by node-only/edge-only scoring is labeled **Not scored**.
- **Common residues / interactions** are separate counts, not a fraction. They
  count terms available in **every structure included in this report**.
- Example: First has all 5 residue terms, but another structure lacks 2. First's
  observed count is 5/5, while common support can still contain only 3 residues.
  In common mode, all structures are scored on those same 3, even for pair focus.
- **Low coverage (<80%)** is a caution to inspect the structure and mapping, not
  a significance test or an automatic reason to reject the result. No flag does
  not prove the model is accurate.
- Raw mode scores each structure on its own available terms; coverage differences
  can therefore change raw score differences.

**Overlap asks: are regional totals counting some of the same terms?**
The overlap table names both regions and counts shared residues and shared
interactions separately. An edge joining residues in two different selections
belongs to both incident-edge regions, even when those selections share no
residues. Individual regional scores remain valid, but adding them double-counts
shared terms. Overlap counts describe enabled selected terms; coverage QC tells
you which are observed and common.

The regional **share** is a share of the sum of absolute selected-region changes,
not a percentage of the whole-protein change. Cancellation and overlapping
regions make those different quantities.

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
- **Compare two structures:** choose First (subtract) and Second (compare)
  using the two selectors, or click a matrix cell. The order is preserved; Swap
  reverses the focused comparison. No O(N²) dropdown is needed. The expandable
  all-pairs heatmap is paginated at 60 columns.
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

Select First and Second in **Compare two structures**, then click a region in **Largest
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
per type control the displayed rows and 3D network only. The compact local bar plot shows
the strongest 20 combined residue/interaction terms; tables and 3D retain all
terms allowed by the display controls. They never change the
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


### Downloads over SSH Port Forwarding

Downloads work through the same forwarded frontend URL used to open PHASE. The
browser requests the ZIP through the frontend API proxy and saves it on your
**laptop/browser machine**, not the remote SSH host. You do not need a separate
backend port forward. Both complete and focused report buttons stay on the page,
show **Preparing download...**, and report API/proxy errors inline so you can retry.

In development mode, ordinary browser links accepting HTML can be handled as SPA
navigation instead of proxied API requests. These report buttons explicitly fetch
an archive and validate its content type; an HTML fallback is not silently saved
as a ZIP. Existing analyses do not need recomputing for this fix.


## Interpretation Tools and Sequence Mismatches

### Start with the score balance

After choosing the first and second structures, the **What drives the net
difference?** panel separates residue and interaction contributions. Their signed
sum is the whole-protein change. The adjacent panel shows positive contributions,
negative contributions, their sum of absolute values, and cancellation:

`cancellation = 1 - abs(sum(changes)) / sum(abs(changes))`.

For example, +15.566 from residues and -13.208 from interactions produce only
+2.358 overall. A small net difference does not imply similar local patterns.
Cancellation is not uncertainty, a p-value, or evidence of biological activation.
For raw support, a separate waterfall component accounts for unmatched coverage.

The regional table now distinguishes **signed regional net** from **absolute term
changes** (the sum of absolute changes of the individual supported terms).
Supported / changed / unchanged counts distinguish genuinely unchanged terms from
excluded or unavailable terms. Changed means exactly nonzero; this is not a
significance threshold. Incident interactions are counted once per region.
Overlapping regions are still not additive. Regional contributions must not be
interpreted as percentages of a small, cancellation-dominated global net.

### Explore beyond predefined regions

The drill-down defaults to **Whole protein (all model terms)**. Choose a saved
region to narrow it. Nodes and edges can be shown separately, and the direction
selector can restrict terms toward either endpoint model. Two short contributor
lists expose the strongest displayed terms in each direction; the tables show
original values in both structures and their signed difference. Top-count,
direction, and magnitude filters change the display, not the score or support.

### Local similarity is a different question

Open **Local contribution-profile similarity** for the distance matrix. It uses
`1 - Pearson r` between raw, per-term model-contrast contributions:

- 0: identical profile up to a uniform offset and positive rescaling.
- 1: uncorrelated profiles.
- 2: opposite profiles.
- Blank: insufficient common features or a constant profile.

The features use the same fixed intersection across **all report structures**,
including the selected mutation policy and enabled node/edge term types. Never
use a different finite-term intersection for each pair. This is a single-axis
score-profile metric, not coordinate RMSD, the multi-axis standardized benchmark
fingerprint, or a statistical outlier test. A pair can have similar profiles but
different global scores. Click a matrix cell to focus its row-to-column comparison.
Paging the matrix never changes support.

### Why can a mutated site be in common support?

The original support mask tests whether a canonical site is mapped and has a
usable assigned label and finite energy contribution. It does **not** establish
amino-acid identity. Sequence alignment intentionally maps substituted positions
to their reference positions. Descriptors are extracted from actual PDB atoms, but
the cluster label and Potts parameters belong to the canonical reference site.
Nonexistent dihedrals are currently represented by zero-valued descriptor
dimensions; finite descriptors therefore do not prove chemical comparability.

In the production theophylline example, reference **THR84** maps to **ALA A:88**
in 5MZJ and 8A2O, and **ALA A:113** in 8PWN. These alanines have no threonine
chi1; their saved chi1/chi2 dimensions are zero. They were nevertheless assigned
labels and subsequently counted as observed. No atoms are changed into threonine,
but evaluating those assignments with the reference-site Hamiltonian can confound
sequence and conformation. Do not interpret the result as native T88 switching.

### Optional Mutation-Controlled View

Mutations remain included in the stored analysis and, by default, in displayed
results. The sidebar **Sequence mismatches** selector defaults to **Original
scores + mutation warnings**. Mutation details and optional orange 3D markers
remain available in either display mode.

Choose **Exclude mismatches + incident edges** to filter results at visualization
time. A site mismatched in *any* report structure is excluded, together
with every incident model edge, from *every* report structure. This conservative
union is fixed across the full report, not just the focused pair. Displayed
scores, ranks, differences, regional statistics and similarity are recomputed
together from stored terms. Original analyses and files are not overwritten, and
no model fitting or cluster reassignment is performed. Switch back to **Original
scores + mutation warnings** to restore the unfiltered result.

This is a Comparative Structural Report projection, not a retroactive change to
all other PHASE analyses. Mismatch means different **base amino-acid identity
relative to the system reference**, not necessarily a biological mutation relative
to UniProt. Protonation/disulfide aliases such as HIE/HIS and CYX/CYS are equivalent;
actual residue names remain visible. Unknown correspondence is explicitly flagged
and is not assumed to be a match or silently excluded by the mismatch-only policy.
Exclusion does not remove broader structural effects of a mutation at other sites.

Each table term includes the mapped actual name and author chain/number for both
structures. Mutation badges identify substitutions. No UniProt position is
inferred using a global offset. In 3D, the optional orange markers identify sites
mismatched in either compared structure, including sites excluded from scoring.
Orange overrides that site's score color and is not an energy value. Markers refer
to the compared structures even if the viewer displays a different reference PDB.

New reports persist `residue_identities.json` with identity provenance. Older
reports can use current alignment sidecars only when their reference/PDB hashes
and mapping match the saved inputs; otherwise identity is unknown. No rerun is
needed when those verified files still exist.

### Downloads and reproducibility

The ZIP preserves original stored report files. It additionally includes
`display_projection.json`, `display_projection.npz`, and
`display_residue_identities.json` describing the current view and mutation policy.
Focused residue/edge CSVs use that same view, retain unavailable values rather
than inventing zeros, and include identity annotations. The ZIP explains which
files are original versus projected. Always state the support scope, mutation
policy, term mode, and structure set when reporting a score or rank.

Use the trash icon beside an existing report to delete only that report folder. Its source states, models and other analyses are retained.
