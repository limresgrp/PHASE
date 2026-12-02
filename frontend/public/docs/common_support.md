# Structure Score Support

## Two Modalities

Static structures can have different missing residues. An unavailable residue
and every interaction touching it are **missing observations**, not zero energy.
The model-pair score is always `E(A) - E(B)` in the existing zero-sum gauge.

- **Common support** (default): intersect observations across **every selected
  state in the analysis run**, then score all states on exactly those terms.
- **Raw**: score each state on its own observed terms. This is diagnostic, not a
  coverage-corrected estimate of a complete structure's energy.

For a report with A, B and C, a residue absent in C is excluded even when focusing
on A versus B. The same is true of edges with that residue as an endpoint.
Selecting a region or changing the displayed pair never creates a new state
intersection. Supported terms with actual value zero remain observed zeros;
regions with no supported observations remain unavailable.

## Configuration and Derived Results

Comparative reports ask for `support_mode` (`common_support` or `raw`) and an
independent `term_mode` (`both`, `nodes`, `edges`). Each configuration produces a
new immutable report. Expensive decompositions are reused across support modes,
region selections and state subsets when their provenance matches.

Benchmarks generate both modalities in one run and persist both sets of derived
results. A global result-view selector chooses the modality consistently for
scores, ranks, label statistics, axis correlations, fingerprints, distances,
PCoA and global/local comparisons. Common support is the default.

Ranks are average-tie percentiles within the analyzed set. They depend on the
structures selected, their support modality and the reference state set. Ranks
are not probabilities or absolute biological coordinates.

## Raw Local Differences and Geometry

A raw score difference can change because an observation exists in one structure
but not another. Such a term has no observed paired local difference. Comparative
drill-down reports paired changes and source-only/destination-only totals
separately; the unmatched contribution explains the coverage-related part of the
raw aggregate change. Missing terms are not painted in 3D as zero contributions.

Raw benchmark fingerprints retain NaN for unavailable terms. Distances that
require missing features remain unavailable, and an incomplete distance matrix
cannot produce a full-set PCoA. PHASE does not invent observations or silently use
a different intersection for each pair to obtain a complete raw geometry.

## Provenance and Exports

Metadata records the support modality/scope, exact state list, common counts,
mask hash, canonical basis and scoring implementation identity. Samples, PDBs,
mappings and models have provenance hashes. Node/edge observation and support
masks are stored with the complete decompositions in the NPZ; reports also store
the effective scoring mask. Region snapshots and mode-specific derived results
are included in downloads. The report configuration hash includes support mode,
state scope, term mode, dependencies, selections and support implementation.

Coverage below 80% is flagged as a QC heuristic, not a significance test. Raw
coverage differences must be considered when comparing scores. Contributions are
model-score terms, not calibrated free energies or causal effects.

## Existing Analyses

Existing files are never silently rewritten or reinterpreted. **Rerun comparative
reports and experimental structure benchmarks** to obtain explicit support
provenance and consistent raw/common derived views. No Potts model refitting is
required. Comparative reports can reuse valid existing decomposition caches.
Legacy benchmark raw-view switching is disabled until regenerated.

Ordinary MD model-pair delta-energy distributions and hotspot/reference-MD
semantics are unchanged. This feature addresses differing structural coverage in
static states; it is not an extra MD-frame filter.
