![PHASE logo](logo.png?raw=true "PHASE")

# PHASE

PHASE (Protein Hamiltonian for Annealed Sampling of conformational Ensembles) is a modular framework for learning reduced Hamiltonians from molecular dynamics trajectories and generating novel protein conformations via calibrated annealed sampling. It bridges analysis and generation by combining trajectory preprocessing, descriptor extraction, metastable state discovery, residue-level clustering, and Potts-based sampling into a reproducible pipeline.

This repository contains:

- `phase/`: core Python library (feature extraction, metastable analysis, clustering, Potts sampling).
- `backend/`: FastAPI server + RQ workers for background jobs.
- `frontend/`: React UI for project and results management.
- `docs/`: method notes and architecture documents.

## Core Concepts

- **Project**: top-level workspace that groups multiple systems.
- **System**: a set of macro-states (PDB + trajectory per state) with stored descriptors.
- **Descriptors**: per-residue dihedral features saved as NPZ for reuse.
- **Metastable states**: optional TICA/MSM-based refinement of macro-states.
- **Cluster NPZ**: per-residue clustering results used by Potts sampling.
- **Analyses**:
  - Static reporters (information imbalance, per-residue signals).
  - Potts sampling + replica exchange / SA-QUBO.

## State Labels

In **System → States**, expand the state details and use **Edit state labels**.
Create reusable labels in the separate **System → Labels** section, for example
`Antagonist` and `ZMA`. Select one or more existing labels in the new-state dialog
or state label editor, then save/create the state. Label counts show how many
states use each label; hover to see their names.

Label Candidate Discovery and Experimental Structure Benchmark select two labels
and automatically include every matching state. Extra tags do not affect the
grouping. States with both selected labels must be corrected or explicitly
excluded; they cannot be counted twice. Unsupported/missing source structures
are reported, never silently skipped. Benchmarks require single-frame states.
Saved results retain the submitted label snapshot; edit tags and rerun/update to
change an analysis cohort. Old schemes are not automatically converted to tags.


Use the trash button next to a label in **System → Labels** to delete it.
After confirmation it is removed from every assigned state as well. Saved
analysis snapshots are unchanged; rerun/update analyses to change their cohort.

The console offers **Edit state labels**, and prompts for labels when adding a
state. The direct CLI replaces all labels on one state:

```bash
python -m phase.scripts.offline_system --root "$PHASE_DATA_ROOT" set-labels \
  --project-id PROJECT --system-id SYSTEM --state-id STATE \
  --label Antagonist --label ZMA
```

Omit both `--label` arguments to clear the state's labels. This changes annotations
only, without rebuilding descriptors or assigning clusters.

## Metadata Layout

Metadata is stored alongside the artifact it describes (system, clusters, models, samples).
Schemas are documented in `docs/metadata/`:
- `docs/metadata/system.md`
- `docs/metadata/descriptors.md`
- `docs/metadata/cluster.md`
- `docs/metadata/potts_model.md`
- `docs/metadata/sample.md`

Optional, frame-aligned C-alpha pair distances can be built incrementally for
an existing cluster. See [Distance cache infrastructure](docs/distance_cache.md)
for console/CLI usage, storage, and the legacy single-bin fallback.
The **Distance analysis** workspace page provides pair histograms, conditional
joint-state heatmaps, saved distance presets, and background conditional-JS jobs.
See [Distance Analysis help](docs/distance_analysis.md) for interpretation.

## Typical Workflow (Web Server)

1. **Create a project**
   - Decide project name and add optional description.
2. **Create a system**
   - Upload one reference PDB, select its protein chain and canonical residues.
   - Use **Reference Structure → Add state / replica** for the reference state, another aligned PDB, or a shared-topology replica. PDB-ID batches support alignment previews.
3. **Upload trajectories + build descriptors**
   - Upload trajectories per state; descriptors are built and stored on disk.
4. **(Optional) Run metastable discovery**
   - Run TICA/MSM to compute metastable states.
5. **Run residue clustering**
   - Generates a Cluster NPZ for Potts sampling.
6. **Run analysis**
   - Static reporters or Potts sampling jobs from the UI.
7. **Visualize results**
   - Use the frontend to explore plots and download artifacts.

Background jobs (metastable discovery, clustering, Potts sampling) are executed by RQ workers. See `docs/clustering_architecture.md` for the clustering fan-out flow.

See [Reference structures and residue correspondence](docs/reference_alignment.md)
for the web/console workflows, missing-residue policy and scientific provenance.
Existing systems without a reference keep their original selections and offsets;
they are not automatically migrated.

## Recommended Pipeline

The recommended way to run PHASE is:

- keep one shared project tree on the host, for example `/scratch/$USER/phase-data`
- let Docker use that tree for the webserver
- let `phase_console` use that same tree locally

This is the best operational model because:

- there is no upload/download step between local CLI and webserver
- local CLI can run heavy jobs directly on the host
- the web UI can immediately visualize the same files
- metadata stays in one place

The rest of this README assumes that this shared-data workflow is your default setup.

See also:

- `docs/shared_data_root.md`
- `docs/docker_gpu.md`

## Shared-Root Setup

This section is the recommended setup to do once, then reuse every day.

### 1. Choose the shared host data root

Use one host directory for all PHASE projects, for example:

```bash
export PHASE_DATA_ROOT=/scratch/$USER/phase-data
mkdir -p "$PHASE_DATA_ROOT"
```

Alternatively, run `./scripts/phase_console.sh` and enter the desired data root at the first prompt.
The console stores that choice in repo-local defaults:

- `.phase_defaults`, used by PHASE helper scripts
- `.env`, read automatically by Docker Compose

The next `phase_console` run will offer the last selected root as the default.

You can verify the active shell value with:

```bash
echo "$PHASE_DATA_ROOT"
```

### 2. Make Docker write files as your user

Generate `.env` for Docker Compose:

```bash
./scripts/compose_env.sh
```

This writes:

```bash
COMPOSE_PROJECT_NAME=<unique docker compose project name>
PHASE_UID=<your uid>
PHASE_GID=<your gid>
PHASE_DOCKER_USER=<your uid>:<your gid>
PHASE_HOST_DATA_ROOT=<host data root mounted into Docker>
PHASE_DATA_ROOT=<your exported PHASE_DATA_ROOT>   # if set
PHASE_FRONTEND_PORT=<optional host frontend port>
PHASE_BACKEND_PORT=<optional host backend port>
PHASE_REDIS_PORT=<optional host redis port>
```

The compose file uses these values so `backend` and `worker` write files as your host user, not as `root`.
`COMPOSE_PROJECT_NAME` also prevents container/network name collisions when several users run PHASE from repos with the same directory name.

Important:

- Docker Compose uses `PHASE_HOST_DATA_ROOT` for the host bind mount; this avoids stale shell `PHASE_DATA_ROOT` values overriding `.env`
- `./scripts/compose_env.sh` reads root defaults from `PHASE_HOST_DATA_ROOT`, then `.phase_defaults`, then shell `PHASE_DATA_ROOT`, then `.env`, then `./data`
- `./scripts/compose_env.sh` preserves port values and `COMPOSE_PROJECT_NAME` already present in `.env`, unless you override them in the shell
- if you choose a root through `phase_console`, Docker will use the same root on the next `docker compose up`
- direct `docker compose up` without `.env` is allowed, but services run as `root`; run `./scripts/compose_env.sh` once to make Docker write as your user

### 3. Start the web stack

CPU-only:

```bash
docker compose up --build
```

With GPU access:

```bash
PHASE_GPU_CDI_DEVICE=nvidia.com/gpu=0 \
docker compose -f docker-compose.yaml -f docker-compose.gpu.yaml up --build
```

### 4. Verify the permission model once

Inside the worker container:

```bash
docker compose exec worker id
```

You should see your host UID/GID, not `0:0`.

On the host:

```bash
find "$PHASE_DATA_ROOT" -maxdepth 2 ! -user "$(id -un)" | head
```

This should ideally return nothing.

### 5. If you already have a root-owned tree

If old Docker runs wrote files as `root`, repair ownership once:

```bash
sudo ./scripts/fix_shared_data_root.sh "$PHASE_DATA_ROOT"
./scripts/compose_env.sh
```

Then restart the stack.

## Normal Daily Usage

After the setup above, day-to-day usage should be simple.

### Start the webserver

CPU-only:

```bash
docker compose up -d
```

With GPU:

```bash
PHASE_GPU_CDI_DEVICE=nvidia.com/gpu=0 \
docker compose -f docker-compose.yaml -f docker-compose.gpu.yaml up -d
```

The web UI is then available at:

- `http://localhost:18080`

Default host ports are intentionally non-standard to avoid clashing with other local Docker web stacks:

- frontend: `18080`
- backend API: `18000`
- redis: `16380`

For multiple users on the same machine, each clone should use a different Compose project name and different host ports. Edit `.env` directly, for example:

```bash
COMPOSE_PROJECT_NAME=phase_raimoc
PHASE_FRONTEND_PORT=18180
PHASE_BACKEND_PORT=18100
PHASE_REDIS_PORT=16180
```

Then start normally:

```bash
./scripts/compose_env.sh
docker compose up -d
```

Replace the project name and port numbers with values unique to that user. The frontend is available at `http://localhost:<PHASE_FRONTEND_PORT>`.

### Development stack

If you explicitly want live reload for frontend/backend/worker, use the
development compose file:

```bash
docker compose -f docker-compose.yaml -f docker-compose.dev.yml up --build
```

That stack runs:

- `uvicorn --reload`
- CRA `react-scripts start`
- auto-restarting RQ worker

It is intentionally not the default. If you see webpack/eslint warnings in the
frontend container logs, you are running the development stack.

### Start `phase_console`

Because `PHASE_DATA_ROOT` is already exported in your shell, just run:

```bash
./scripts/phase_console.sh
```

`phase_console` will now operate by default on the same shared root used by the webserver.

### How to work normally

The intended workflow is:

1. create/manage projects and systems in the web UI or in `phase_console`
2. run heavy fits, sampling, or multiprocessing tasks locally with `phase_console`
3. open the web UI to inspect the exact same outputs
4. alternate freely between local CLI and webserver, because both are reading and writing the same project tree

### What path each side should use

Use:

- local CLI: `PHASE_DATA_ROOT=/scratch/$USER/phase-data`
- inside Docker: `/data/phase`

This is expected and correct. They point to the same files through the Docker bind mount.

### What not to do

- do not run `phase_console` with `sudo`
- do not point local CLI tools at `/data/phase`
- do not keep a separate local `./data` tree if your real projects are in `/scratch/$USER/phase-data`
- do not start Docker before running `./scripts/compose_env.sh` at least once

## Quick Start Summary

One-time setup:

```bash
echo 'export PHASE_DATA_ROOT=/scratch/$USER/phase-data' >> ~/.bashrc  # or ~/.zshrc
source ~/.bashrc  # or source ~/.zshrc
mkdir -p "$PHASE_DATA_ROOT"
./scripts/compose_env.sh
docker compose up --build
```

Normal use:

```bash
docker compose up -d
./scripts/phase_console.sh
```

Normal use with GPU web jobs:

```bash
PHASE_GPU_CDI_DEVICE=nvidia.com/gpu=0 \
docker compose -f docker-compose.yaml -f docker-compose.gpu.yaml up -d
./scripts/phase_console.sh
```

## Running with Docker

Requirements: Docker + Docker Compose.

```bash
# Build and start all services
docker compose up --build
```

If you want Docker containers to use host GPUs for Potts fitting, see `docs/docker_gpu.md`.

Services:
- Backend API: `http://localhost:18000` (OpenAPI docs at `/docs`)
- Frontend: `http://localhost:18080`

Data is stored under the Docker volume mapped to `PHASE_DATA_ROOT` inside the container (default in compose: `/data/phase`).

## Shared Data Root

This is the recommended setup. The full operational guide is in `docs/shared_data_root.md`.

### Multiple Workers

To enable parallel background jobs (including fan-out clustering), scale the worker service:

```bash
# Example: 4 worker processes
docker compose up --build --scale worker=4
```

Note: more workers increases CPU and memory usage. If you only run one worker, the clustering job will fall back to a single-process path.

## Running Locally (Without Docker)

Python 3.11+ recommended.

This mode is mainly useful for development of the backend/frontend themselves.
For normal project work, prefer the shared-data workflow above instead of a fully separate local-only tree.

```bash
uv venv .venv
source .venv/bin/activate
uv pip install -r requirements.txt
uv pip install -r backend/requirements.txt
uv pip install -e .

# Backend
uvicorn backend.main:app --reload
```

Start the frontend in another terminal:

```bash
cd frontend
npm install
npm start
```

## Local Potts Model Fitting

You can fit Potts models on a separate machine (e.g., with CUDA) and upload the
`potts_model.npz` back to the web UI.

1) Create a dedicated uv environment once:

```bash
./scripts/potts_setup.sh
source .venv-potts-fit/bin/activate
```

2) Run the interactive fitter (requires an active venv):

```bash
./scripts/potts_fit.sh
```

The script prompts for the input Cluster NPZ, PLM hyperparameters, and device
(`auto`, `cuda`, or `cpu`). The fitted model is saved as `potts_model.npz` in the
chosen results directory.

## Structure Score Support

Static-structure benchmarks and comparative reports default to **common support**:
one node/edge intersection across all states in the analysis. **Raw** scoring is
also available, with per-state coverage made explicit. These are computational
modalities, not plotting filters; ordinary MD delta-energy calculations do not
change. See [support semantics and migration](docs/common_support.md).

## Comparative Structural Report

**Comparative Structural Report** compares two or more PDB-only states
along a model-pair axis, aggregating saved residue selections with common-support
masking, explicit overlap QC and reusable decompositions. Open **Comparative report**
in the web navigation or console cluster menu. See the
[setup and interpretation guide](docs/comparative_structural_report.md).
It includes residue/edge drill-down, on-demand mapped 3D views, state-by-region
heatmaps and ZIP downloads (including focused contribution CSVs). Existing
reports need no recomputation; see the help page for offline export options.

## Label Candidate Discovery

Use **Label candidates** in the system navigation, or the cluster action of the
same name in `./scripts/phase_console.sh`, to discover label-associated residue
and interaction terms from saved benchmark/report contributions. No model fitting
or energy recomputation is needed. Results include exact/Monte Carlo permutation
tests, separate node/edge FDR, descriptive stability, correlation modules, mapped
3D inspection and eligibility-gated held-out contribution checks. The **Automatic** tab identifies strong cross-axis terms using unsigned effect recurrence and conservative all-axis evidence, with direct 3D highlighting; it can reuse existing multi-axis results.

See the [inputs, statistical limits and interpretation guide](docs/label_candidate_discovery.md).

## Experimental Structure Benchmark

Open **Structure benchmark** in the system navigation, or choose **Experimental
Structure Benchmark** from a console cluster menu. Compare static/PDB-only states
across multiple model contrasts using separate user label schemes, masked and
common-support scores, rank maps, label statistics, hotspots, local fingerprints,
PCoA and coverage QC. Jobs are asynchronous and export immutable CSV/JSON/NPZ bundles.
PHASE does not infer biological meaning from these comparisons.
See [setup, mathematics, parameters and interpretation](docs/experimental_structure_benchmark.md).

## Model-pair Hotspots

Use **Model-pair analysis -> Discriminative hotspots** on the webserver, or
**Model-pair discriminative hotspots** in the console cluster menu, to rank
endpoint-discriminating residues and interactions and inspect their filtered 3D network.
The independent analysis supports parameter contrasts, MD reference ensemble effects,
and block-bootstrap uncertainty. See [inputs, scores and interpretation](docs/model_pair_hotspots.md).
These scores prioritize candidates; they do not establish causal mutational effects.

## Notes

- The backend uses Redis to queue jobs. In Docker, Redis is started automatically.
- Results are persisted to `PHASE_DATA_ROOT/results` and referenced in run metadata.
- For API details, use the OpenAPI docs at `/docs`.
- Potts models can be fit once and reused for sampling. See `docs/potts_overview.md` for CLI examples.
