# System Metadata (`system.json`)

Location
`projects/<project_id>/systems/<system_id>/system.json`

Purpose
System-level metadata only. It should not contain cluster, Potts model, or sampling metadata. Those live in their respective subfolders.

Required fields
- `system_id` (string)
- `project_id` (string)
- `name` (string)
- `description` (string or null)
- `created_at` (ISO8601 string)

Common fields
- `label_catalog` (array of strings): reusable, system-scoped state tags, including unused tags.
- `reference_pdb_file` (relative path or null): immutable reference topology.
- `reference_chain_id` (string or null): chosen protein chain, empty string for unnamed.
- `reference_sequence` (string or null): observed coordinate sequence.
- `reference_residue_records` (array): ordered index/key/chain/resid/insertion-code/resname identities.
- `reference_residue_keys` (array): selected keys in reference coordinate order.
- `reference_selection` (string or null): MDAnalysis selection evaluated on reference.
- `reference_alignment_metadata_file` (relative path or null): reference provenance.
- `status` (string) – `"processing" | "ready" | "single-ready" | "awaiting-descriptor" | "pdb-only" | "empty"`
- `macro_locked` (bool)
- `metastable_locked` (bool)
- `analysis_mode` (string or null) – `"macro" | "metastable"` (or null)
- `residue_selections` (object or array or null)
- `residue_selections_mapping` (object)
- `descriptor_metadata_file` (string or null)
- `metastable_model_dir` (string or null)
- `metastable_states` (array of objects)
- `states` (object mapping `state_id` -> state metadata)

State metadata (per `states[state_id]`)
- `labels` (array of strings): zero or more manually assigned tags; labels are not mutually exclusive.
- `alignment_status`: `reference`, `aligned`, `partial`, or null/legacy.
- `missing_residue_keys`: canonical keys with absent coordinates after descriptor building; columns remain present as NaN descriptors and cluster label -2, with a separate sample missing mask.
- `reference_alignment`: alignment provenance with `metadata_file` pointing at the authoritative state sidecar. Includes forward/reverse residue maps, coverage, identity, gaps, missing selected keys, scoring settings, source and structure fingerprints.
- `state_id` (string)
- `name` (string)
- `pdb_file` (string or null)
- `trajectory_file` (string or null)
- `descriptor_file` (string or null)
- `descriptor_metadata_file` (string or null)
- `n_frames` (int)
- `stride` (int)
- `source_traj` (string or null)
- `slice_spec` (string or null)
- `residue_selection` (string or null)
- `residue_keys` (array of strings)
- `residue_mapping` (object)
  For reference-aligned states these are exact target topology selections, not integer offsets. See [Reference alignment](../reference_alignment.md).
- `metastable_labels_file` (string or null)
- `role` (string or null)
- `created_at` (ISO8601 string)

Derived fields (computed at runtime, not persisted)
- `descriptor_keys` (array of strings)
- `analysis_states` (array of objects)
- `metastable_clusters` (array of cluster entries; see `cluster.md`)

## State Label Registry

`state_labels.json` in the system folder is authoritative for label edits.
It contains `revision`, a reusable `labels` catalog and `states`, mapping each state
ID to `{created_at, labels}`. The creation token prevents a reused/deleted ID from
inheriting another state's old labels. Tags are mirrored into each state's
`state_metadata.json`; registry values override stale background-job metadata.
Label writes use a file lock and atomic publication. Clones copy the registry but
subsequent edits are independent. Label changes do not rebuild scientific data.

Label analyses use `state_label_pair: [A, B]` to resolve all current members.
The full tags, selected membership and explicit overlap exclusions are snapshotted
at submission. A state cannot enter both groups. No implicit conversion from old
per-analysis label schemes is performed; existing result snapshots stay readable.
