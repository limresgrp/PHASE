# Model-pair Analysis

## What Question Does This Page Answer?

**How do selected trajectories or PDBs behave under two endpoint Potts models,
and where does their local model preference or strain come from?**

Use **Model-pair analysis** to examine one model contrast in detail. Select
models A and B and the ensembles to evaluate. A and B are user-chosen endpoints,
not automatically inactive and active. Each tab answers a different question:

| Tab / view | Use it to ask | Read it as |
|---|---|---|
| Delta energy distributions | Where does each ensemble sit on the A-versus-B score axis? | Each curve summarizes frame scores E(A) - E(B). Lower is relatively A-like; higher is relatively B-like. A single PDB is a line. |
| Commitment | Which local terms repeatedly favor one endpoint? | A frequency of local preference across frames, not a kinetic committor or an activation probability. |
| Frustration | Where is local strain high, and under which endpoint? | A normalized local-strain diagnostic, not the same quantity as delta energy. |
| Discriminative hotspots | Which residue/interaction terms best distinguish the reference endpoints? | Ranked parameter differences or reference-ensemble discrimination, depending on mode. |

**Start here:** open an existing delta-energy analysis, check the actual A/B
names and common support, then inspect a region or local diagnostic if needed.
Do not interpret zero delta energy as a biological dividing line; compare
ensembles and their ordering on the same axis and support.

## What Does the 3D View Mean?

The loaded PDB supplies geometry; the selected analysis/sample supplies values.
Loading a different PDB does not recompute the analysis on that PDB.

- **Commitment:** red = A-leaning, blue = B-leaning local preference.
- **Symmetric frustration:** green = lower strain, red = higher strain. Here red does NOT mean A-like.
- **Frustration polarity:** red = less frustrated under A, blue = less frustrated under B.
- **Centered displays:** values are deviations from your selected MD baseline, not absolute levels.
- **Hotspots:** unsigned importance uses pale-to-orange; signed ensemble preference uses red A-like / blue B-like. Importance and preference are different.

Check the metric, sample, frame/average, centering and edge-blending controls
before interpreting a color. Edge-weighted residue colors include incident
interactions; they are not node-only measurements. None of these views proves
causal allostery or a mutation effect.

## Which Related Page Should I Use?

| Your question | Page |
|---|---|
| Compare ensembles and local diagnostics on one model pair | Model-pair analysis |
| Position many static PDBs on several model-pair axes | Experimental Structure Benchmark |
| Explain the difference between two PDBs in named regions and terms | Comparative Structural Report |

The benchmark gives an overview; the report explains a focused structural
comparison. They share energetic ingredients but do not display the same statistic.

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


This analysis compares one or more clustered trajectories against a fixed pair of endpoint Potts models:

- `model A`
- `model B`

It stores commitment and local frustration outputs for every selected sample. Delta-energy distributions can be run as a separate analysis from the same web page or from `phase_console`.

## Include Newly Added States

In the model-pair web page, **State coverage** shows states absent from each
analysis on the current tab. Click **Review & update**, select missing states,
and submit a background update. Existing samples, endpoint order and stored
settings are preserved; new states are added, never substituted for old inputs.
Use **Check** to refresh after adding or building a state in another page.

Build descriptors first. A missing cluster assignment is created within the same
job using one process; a single RQ worker is sufficient. Ambiguous assignments
are flagged instead of choosing an arbitrary sample. New trajectories use all
frames, while existing delta-energy random frame limits and seed are retained.
No Potts fitting is repeated. Endpoint-frustration normalization is recomputed
using the extended ensemble set, so its normalized values can change.

The updated analysis replaces the selected result in place, preserving its ID,
name, links and original creation timestamp. Results are built separately and
published only after successful computation; failures leave/restore the previous
result. No extra entry is created. All settings come from the selected saved analysis, not the controls
for running a new one. Presence checks do not detect modified data under an
already included state ID.

## Commitment

Commitment measures which endpoint is locally preferred by the delta parameters:

- residue commitment: `q_i = Pr(Δh_i(x_i) < 0)`
- edge commitment: `q_ij = Pr(ΔJ_ij(x_i, x_j) < 0)`

Interpretation:

- `q ≈ 1`: A-leaning under the chosen A/B ordering
- `q ≈ 0`: B-leaning
- `q ≈ 0.5`: locally neutral / mixed

The web page can display:

- raw `q`
- centered `q - 0.5`

## Frustration

Frustration is computed from endpoint-local energies on every frame.

For residues:

- compute residue-local energy under `model A`
- compute residue-local energy under `model B`
- compare each residue against its graph neighborhood in the same frame

For edges:

- compute the edge coupling contribution under `model A`
- compute the edge coupling contribution under `model B`
- compare each selected edge against incident selected edges in the same frame

Raw frustration values are then normalized **per sample** using all values from the whole trajectory:

- node A channel: median / robust scale over all residue raw frustrations in the sample
- node B channel: same
- edge A/B channels: same over selected edges

Saved normalization parameters:

- `node_norm_center_a`, `node_norm_scale_a`
- `node_norm_center_b`, `node_norm_scale_b`
- `edge_norm_center_a`, `edge_norm_scale_a`
- `edge_norm_center_b`, `edge_norm_scale_b`

Derived channels:

- symmetric frustration: `0.5 * (z_A + z_B)`
- polarity frustration: `z_A - z_B`

Interpretation:

- symmetric: hotspots strained under both endpoints
- polarity: direction of the local conflict
- webserver color convention for polarity: red means **more A-like** (less frustrated under model A), blue means more B-like

## Delta Energy

Delta energy is available as an independent analysis. It computes a global endpoint score for every selected frame:

- `ΔE = E_model_A - E_model_B`

Interpretation:

- `ΔE < 0`: the frame is energetically lower under model A
- `ΔE > 0`: the frame is energetically lower under model B
- distribution overlap between trajectories suggests that the endpoint pair does not separate those trajectories globally

The web page shows these values on the `Delta energy distributions` tab. Histogram bars are kept neutral gray; the fitted/smoothed distribution curves carry the sample colors. A display toggle can show either histograms plus fitted curves or fitted curves only. The trajectory selector also controls each curve's color and line style and can add a vertical marker at the fitted-curve maximum. Peak-marker dash and height are configurable; a blank height uses 110% of the tallest displayed curve. When launching this analysis, each selected trajectory can use all frames or a random subset with a per-trajectory frame limit.

In the new delta-energy analysis dialog, **Advanced: compare multiple models →
Run all unique model pairs** creates a separate ordinary analysis for every
unique pair. A, B, C generates A–B, A–C, B–C; N models generate N(N−1)/2 jobs.
The preview shows orientation: earlier selected model = A, later = B,
and ΔE = E(A) − E(B). Trajectories, frame limits, random seed and other settings
are reused for every pair. Web jobs queue independently (one worker suffices),
with aggregate progress; failures do not cancel successful or pending pairs.
Existing analysis storage, display and deletion remain independent per pair.
The advanced setting applies to delta-energy, not commitment/frustration runs.

The `phase_console` delta-energy command offers the same advanced multi-model
prompt. Direct CLI usage accepts `--model-ids a,b,c` instead of
`--model-a-id a --model-b-id b`. Local pairs run sequentially, using the existing
within-pair worker setting; all pairs are attempted and a nonzero exit status
reports any failures. Existing single-pair invocations are unchanged.

A single analyzed frame is drawn as a vertical line at its exact delta energy,
not a histogram or fitted density. Its height matches the tallest displayed
distribution (including histogram bars when enabled), so it does not inflate
the density axis. It retains the sample color, line style, legend and hover info.
When only single-frame states are selected, lines use a fallback height of 1.

## Saved outputs

Main analysis file:

- `clusters/<cluster_id>/analyses/endpoint_frustration/<analysis_id>/analysis.npz`

Per-sample framewise files:

- `clusters/<cluster_id>/analyses/endpoint_frustration/<analysis_id>/samples/<sample_id>.npz`

Main NPZ contains compact per-sample summaries used by the web UI:

- `q_residue_all`
- `q_edge`
- `frustration_node_sym_mean`, `frustration_node_sym_std`, `frustration_node_sym_median`
- `frustration_node_pol_mean`, `frustration_node_pol_std`, `frustration_node_pol_median`
- `frustration_edge_sym_mean`, `frustration_edge_sym_std`, `frustration_edge_sym_median`
- `frustration_edge_pol_mean`, `frustration_edge_pol_std`, `frustration_edge_pol_median`
- `D_residue`, `D_edge`
- `top_edge_indices`

Per-sample NPZ contains framewise arrays:

- `frustration_node_sym_framewise`
- `frustration_node_pol_framewise`
- `frustration_edge_sym_framewise`
- `frustration_edge_pol_framewise`
- `global_node_sym_framewise`
- `global_node_pol_framewise`
- `global_edge_sym_framewise`
- `global_edge_pol_framewise`

## Parameters

- `model A`, `model B`: endpoint Potts models to compare
- `sample_ids`: trajectories to analyze
- `md_label_mode`
  - `assigned`: use assigned residue labels
  - `halo`: use halo labels when present
- `keep_invalid`
  - off by default
  - when off, invalid frames are removed before commitment/frustration are computed
- `top_k_edges`
  - number of highest-`|ΔJ|` edges kept for per-edge frustration and edge-weighted residue blending
- `workers`
  - optional sample-level parallelism
  - `0` or omitted means automatic worker count
  - each worker processes one selected sample at a time
- `progress`
  - CLI and `phase_console` can show a sample-level progress bar
  - web jobs expose the same progress through the job status bar

## Web page

The endpoint page shows four bar plots for the selected sample:

- residue commitment
- edge commitment
- residue frustration
- edge frustration

It also shows a delta-energy distribution panel for all samples stored in the selected analysis.

Frustration can be shown either as:

- raw normalized values
- centered values relative to selected reference MD trajectories already included in the analysis

Color scale used in the web page:

- symmetric (raw): green = low frustration, red = high frustration
- symmetric (centered): green = lower than reference MD, red = higher than reference MD
- polarity: red = more A-like, blue = more B-like

Edge-weighted residue coloring:

- blends residue values with incident edge values
- weighted by `|ΔJ|`
- default weight: `0.75`
- default state on webserver: disabled
- UI applies a post-blend contrast normalization to avoid flat/blunted colors when edge blending is enabled

## 3D page

The 3D viewer can color residues by:

- commitment
- frustration (symmetric or polarity)

It uses the same edge-weighted residue blending toggle as the 2D page.

## Independent Delta-Energy Outputs

Standalone delta-energy analyses are stored under:

- `clusters/<cluster_id>/analyses/delta_energy/<analysis_id>/analysis.npz`

The NPZ contains:

- `sample_ids`, `sample_labels`, `sample_types`
- `sample_available_frame_counts`, `sample_frame_counts`, `sample_frame_limits`
- `delta_energy_bins`, `delta_energy_hist`
- `delta_energy_mean`, `delta_energy_std`, `delta_energy_median`, `delta_energy_min`, `delta_energy_max`

`sample_frame_limits` is `0` when all available frames were used; otherwise it records the requested random subset size.
