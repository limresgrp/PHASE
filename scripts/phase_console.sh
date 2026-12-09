#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "${ROOT_DIR}/scripts/phase_defaults.sh"
source "${ROOT_DIR}/scripts/offline_select.sh"

CLI_ROOT=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --root)
      CLI_ROOT="${2:-}"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1" >&2
      echo "Usage: $0 [--root PATH]" >&2
      exit 1
      ;;
  esac
done

if [ -d "${ROOT_DIR}/.venv-potts-fit" ]; then
  DEFAULT_ENV="${ROOT_DIR}/.venv-potts-fit"
elif [ -d "${ROOT_DIR}/.venv" ]; then
  DEFAULT_ENV="${ROOT_DIR}/.venv"
else
  DEFAULT_ENV="${ROOT_DIR}/.venv-potts-fit"
fi
USE_SLUG_IDS="false"
SAVED_ROOT="$(phase_read_key "$(phase_defaults_file "$ROOT_DIR")" PHASE_DATA_ROOT)"
DEFAULT_ROOT="${CLI_ROOT:-${OFFLINE_ROOT:-${SAVED_ROOT:-${PHASE_DATA_ROOT:-${ROOT_DIR}/data}}}}"

ensure_env() {
  if [ -n "${VIRTUAL_ENV:-}" ] && [ -x "${VIRTUAL_ENV}/bin/python" ]; then
    return 0
  fi
  echo "No active virtual environment detected."
  if [ -x "${DEFAULT_ENV}/bin/python" ]; then
    echo "Activate it with: source ${DEFAULT_ENV}/bin/activate"
  else
    echo "Create one first: scripts/potts_setup.sh"
  fi
  return 1
}

print_state_summary() {
  set +e
  local lines="$1"
  if [ -z "$lines" ]; then
    echo "  (no states)"
    set -e
    return
  fi
  while IFS='|' read -r col1 col2 col3 col4 col5; do
    [ -z "$col1" ] && continue
    echo "  - ${col2:-$col1} (${col1})"
    [ -n "$col3" ] && echo "      pdb: $col3"
    [ -n "$col4" ] && echo "      traj: $col4"
    [ -n "$col5" ] && echo "      descriptors: $col5"
  done <<< "$lines"
  set -e
}

print_simple_list() {
  set +e
  local lines="$1"
  if [ -z "$lines" ]; then
    echo "  (none)"
    set -e
    return
  fi
  while IFS='|' read -r col1 col2 col3 col4; do
    [ -z "$col1" ] && continue
    echo "  - ${col2:-$col1} (${col1})"
    [ -n "$col3" ] && echo "      path: $col3"
    [ -n "$col4" ] && echo "      data: $col4"
  done <<< "$lines"
  set -e
}

print_model_list() {
  set +e
  local lines="$1"
  if [ -z "$lines" ]; then
    echo "  (none)"
    set -e
    return
  fi
  while IFS='|' read -r model_id name path cluster_id; do
    [ -z "$model_id" ] && continue
    echo "  - ${name:-$model_id} (${model_id})"
    [ -n "$cluster_id" ] && echo "      cluster: ${cluster_id}"
    [ -n "$path" ] && echo "      path: $path"
  done <<< "$lines"
  set -e
}

print_sample_list() {
  set +e
  local lines="$1"
  if [ -z "$lines" ]; then
    echo "  (none)"
    set -e
    return
  fi
  while IFS='|' read -r cluster_id name sample_type path; do
    [ -z "$cluster_id" ] && continue
    echo "  - ${name} (${sample_type})"
    echo "      cluster: ${cluster_id}"
    [ -n "$path" ] && echo "      path: $path"
  done <<< "$lines"
  set -e
}

export_projects_zip() {
  if [ -z "${OFFLINE_ROOT:-}" ]; then
    echo "Offline root not set."
    return 1
  fi
  local projects_dir="${OFFLINE_ROOT}/projects"
  if [ ! -d "$projects_dir" ]; then
    echo "Projects directory not found at: ${projects_dir}"
    return 1
  fi
  local ts
  ts="$(date +%Y%m%d_%H%M%S)"
  local default_path="${OFFLINE_ROOT}/projects_dump_${ts}.zip"
  local out_path
  out_path="$(prompt "Export zip path" "$default_path")"
  out_path="$(trim "$out_path")"
  if [ -z "$out_path" ]; then
    echo "Export canceled."
    return 0
  fi
  python - <<PY
import pathlib
import shutil

root = pathlib.Path(r"$OFFLINE_ROOT")
out_path = pathlib.Path(r"$out_path")
base_name = out_path
if out_path.suffix.lower() == ".zip":
    base_name = out_path.with_suffix("")
base_name.parent.mkdir(parents=True, exist_ok=True)
archive = shutil.make_archive(str(base_name), "zip", root_dir=str(root), base_dir="projects")
print(f"Projects archive saved to: {archive}")
PY
}

pause() {
  read -r -p "Press Enter to continue..." _ || true
}

project_menu() {
  while true; do
    echo ""
    echo "Projects:"
    python -m phase.scripts.offline_browser --root "$OFFLINE_ROOT" list-projects || true
    echo ""
    ACTION_LINES=$'open|Open project\nnew|Create project\nmigrate|Migrate IDs to name slugs\nexport|Export projects zip\nrefresh|Refresh list\nquit|Quit'
    ACTION_ROW="$(offline_choose_one "Project actions:" "$ACTION_LINES")"
    ACTION="$(printf "%s" "$ACTION_ROW" | awk -F'|' '{print $1}')"
    case "$ACTION" in
      open)
        if offline_select_project; then
          system_menu
        fi
        ;;
      new)
        NAME="$(prompt "Project name" "Project")"
        DESC="$(prompt "Project description" "")"
        EXTRA_ARGS=()
        if [ "$USE_SLUG_IDS" = "true" ]; then
          EXTRA_ARGS+=(--use-slug-ids)
        fi
        python -m phase.scripts.offline_system --root "$OFFLINE_ROOT" init-project --name "$NAME" ${DESC:+--description "$DESC"} "${EXTRA_ARGS[@]}"
        ;;
      migrate)
        echo ""
        echo "Planned migrations:"
        python -m phase.scripts.offline_migrate --root "$OFFLINE_ROOT" --dry-run || true
        if prompt_bool "Apply these changes? (y/N)" "N"; then
          python -m phase.scripts.offline_migrate --root "$OFFLINE_ROOT"
          echo "Migration complete."
        else
          echo "No changes made."
        fi
        ;;
      export)
        export_projects_zip
        pause
        ;;
      refresh) ;;
      quit|"")
        return 0
        ;;
    esac
  done
}

system_menu() {
  while true; do
    echo ""
    echo "Project: ${OFFLINE_PROJECT_NAME:-$OFFLINE_PROJECT_ID} (${OFFLINE_PROJECT_ID})"
    echo "Systems:"
    python -m phase.scripts.offline_browser --root "$OFFLINE_ROOT" list-systems --project-id "$OFFLINE_PROJECT_ID" || true
    echo ""
    ACTION_LINES=$'open|Open system\nnew|Create system\nclone|Clone system (states, clusters, models, MD samples)\nback|Back to projects'
    ACTION_ROW="$(offline_choose_one "System actions:" "$ACTION_LINES")"
    ACTION="$(printf "%s" "$ACTION_ROW" | awk -F'|' '{print $1}')"
    case "$ACTION" in
      open)
        if offline_select_system; then
          state_menu
        fi
        ;;
      new)
        NAME="$(prompt "System name" "System")"
        DESC="$(prompt "System description" "")"
        EXTRA_ARGS=()
        if [ "$USE_SLUG_IDS" = "true" ]; then
          EXTRA_ARGS+=(--use-slug-ids)
        fi
        REF="$(prompt "Reference PDB path (required for new systems)" "")"
        [ -n "$REF" ] || { echo "Reference PDB required."; continue; }
        CHAIN="$(prompt "Reference chain (blank = longest protein chain)" "")"
        SELECTION="$(prompt "Residue selection on reference" "protein")"
        EXTRA_ARGS+=(--reference "$REF" --selection "$SELECTION")
        [ -z "$CHAIN" ] || EXTRA_ARGS+=(--chain-id "$CHAIN")
        python -m phase.scripts.offline_system --root "$OFFLINE_ROOT" create-system --project-id "$OFFLINE_PROJECT_ID" --name "$NAME" ${DESC:+--description "$DESC"} "${EXTRA_ARGS[@]}"
        ;;
      clone)
        if offline_select_system; then
          SOURCE_SYSTEM_ID="$OFFLINE_SYSTEM_ID"
          SOURCE_SYSTEM_NAME="${OFFLINE_SYSTEM_NAME:-$OFFLINE_SYSTEM_ID}"
          NAME="$(prompt "New system name" "${SOURCE_SYSTEM_NAME} clone")"
          DESC="$(prompt "New system description (blank inherits source)" "")"
          EXTRA_ARGS=()
          if [ "$USE_SLUG_IDS" = "true" ]; then
            EXTRA_ARGS+=(--use-slug-ids)
          fi
          echo "Cloning states, clusters, Potts models, and MD samples. Potts samples and analyses are excluded..."
          python -m phase.scripts.offline_system \
            --root "$OFFLINE_ROOT" \
            clone-system \
            --project-id "$OFFLINE_PROJECT_ID" \
            --source-system-id "$SOURCE_SYSTEM_ID" \
            --name "$NAME" \
            ${DESC:+--description "$DESC"} \
            "${EXTRA_ARGS[@]}"
          unset OFFLINE_SYSTEM_ID OFFLINE_SYSTEM_NAME
        fi
        ;;
      back|"")
        return 0
        ;;
    esac
  done
}

cluster_menu() {
  while true; do
    echo ""
    echo "Project: ${OFFLINE_PROJECT_NAME:-$OFFLINE_PROJECT_ID} (${OFFLINE_PROJECT_ID})"
    echo "System: ${OFFLINE_SYSTEM_NAME:-$OFFLINE_SYSTEM_ID} (${OFFLINE_SYSTEM_ID})"
    echo "Cluster: ${OFFLINE_CLUSTER_NAME:-$OFFLINE_CLUSTER_ID} (${OFFLINE_CLUSTER_ID})"
    echo ""
    ACTION_LINES=$'list-models|List Potts models\nlist-samples|List sampling runs\nfit|Fit Potts model\nfit-delta|Fit delta Potts model\nlambda-model|Create lambda model\nsample|Run sampling\nsampling-analysis|Sampling Explorer analysis\nendpoint-frustration|Endpoint commitment/frustration analysis\ndelta-energy|Delta energy distribution analysis\nhamiltonian-spectral|Hamiltonian spectral analysis\nspectral-intersection|Spectral set-intersection analysis\npiston-ligand|Piston ligand projection analysis\ntransient-states|Transient-state analysis\nlambda-sweep|Lambda sweep sampling\ngibbs-relax|Gibbs relaxation analysis\nligand-completion|Ligand completion analysis\ndelta-js|Delta JS analysis\npotts-nn|Potts NN mapping analysis\nbackmapping-dataset|Build backmapping dataset\npatch-cluster|Patch cluster residues\nassign-md|Assign macro states to cluster (md_eval)\nback|Back to systems'
    ACTION_LINES+=$'\nexperimental-benchmark|Experimental Structure Benchmark'
    ACTION_LINES+=$'\ncomparative-report|Comparative Structural Report'
    ACTION_LINES+=$'\nlabel-candidates|Label candidate discovery'
    ACTION_LINES+=$'\nmodel-pair-hotspots|Model-pair discriminative hotspots'
    ACTION_LINES+=$'\nrmsd-ordering|RMSD endpoint ordering analysis'
    ACTION_LINES+=$'\ndistance-cache|Build/inspect CA distance cache'
    ACTION_ROW="$(offline_choose_one "Cluster actions:" "$ACTION_LINES")"
    ACTION="$(printf "%s" "$ACTION_ROW" | awk -F'|' '{print $1}')"
    case "$ACTION" in
      list-models)
        echo ""
        echo "Potts models:"
        MODEL_LINES="$(_offline_list list-models --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" || true)"
        MODEL_LINES="$(printf "%s\n" "$MODEL_LINES" | awk -F'|' -v cid="$OFFLINE_CLUSTER_ID" '$4==cid')"
        print_model_list "$MODEL_LINES"
        pause
        ;;
      list-samples)
        echo ""
        echo "Samples:"
        SAMPLE_LINES="$(_offline_list list-sampling --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" || true)"
        SAMPLE_LINES="$(printf "%s\n" "$SAMPLE_LINES" | awk -F'|' -v cid="$OFFLINE_CLUSTER_ID" '$1==cid')"
        print_sample_list "$SAMPLE_LINES"
        pause
        ;;
      fit)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_fit.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID" \
          --npz "$OFFLINE_CLUSTER_PATH"
        ;;
      fit-delta)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_delta_fit.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        ;;
      lambda-model)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_lambda_model.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      sample)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_sampling.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID" \
          --npz "$OFFLINE_CLUSTER_PATH"
        ;;
      sampling-analysis)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_analyze.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      experimental-benchmark)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/experimental_structure_benchmark.sh" --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      comparative-report)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_comparative_report.sh" --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      label-candidates)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/label_candidates.sh" --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      model-pair-hotspots)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_model_pair_hotspots.sh" --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      endpoint-frustration)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_endpoint_frustration.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      delta-energy)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_delta_energy.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      hamiltonian-spectral)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_hamiltonian_spectral.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      spectral-intersection)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_spectral_intersection.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      piston-ligand)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_piston_ligand_projection.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      rmsd-ordering)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/rmsd_ordering.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      transient-states)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_transient_states.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      lambda-sweep)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_lambda_sweep.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      gibbs-relax)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_gibbs_relaxation.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      ligand-completion)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_ligand_completion.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      distance-cache)
        ensure_env || return 0
        bash "${ROOT_DIR}/scripts/distance_cache.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      delta-js)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_delta_js.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      potts-nn)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/potts_nn_mapping.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      backmapping-dataset)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/backmapping_dataset.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      patch-cluster)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/cluster_patch.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --cluster-id "$OFFLINE_CLUSTER_ID"
        pause
        ;;
      assign-md)
        ensure_env || return 0
        STATE_IDS=""
        if prompt_bool "Assign all descriptor-ready macro states? (Y/n)" "Y"; then
          STATE_IDS=""
        else
          STATE_ROWS="$(offline_select_states)"
          if [ -z "$(printf "%s" "$STATE_ROWS" | awk 'NF {print; exit}')" ]; then
            echo "No states selected."
            pause
            continue
          fi
          STATE_IDS="$(printf "%s\n" "$STATE_ROWS" | awk -F'|' '{print $1}' | awk 'NF' | paste -sd',' -)"
          if [ -z "$STATE_IDS" ]; then
            echo "No states selected."
            pause
            continue
          fi
        fi
        RES_WORKERS="$(prompt "Residue workers per state (1=sequential, 0=auto)" "0")"
        if ! [[ "$RES_WORKERS" =~ ^-?[0-9]+$ ]]; then
          RES_WORKERS="0"
        fi
        CMD=(
          python -m phase.scripts.evaluate_all_states
          --root "$OFFLINE_ROOT"
          --project-id "$OFFLINE_PROJECT_ID"
          --system-id "$OFFLINE_SYSTEM_ID"
          --cluster-id "$OFFLINE_CLUSTER_ID"
          --workers "$RES_WORKERS"
        )
        if [ -n "$STATE_IDS" ]; then
          CMD+=(--state-ids "$STATE_IDS")
        fi
        "${CMD[@]}"
        pause
        ;;
      back|"")
        return 0
        ;;
    esac
  done
}

state_menu() {
  while true; do
    echo ""
    echo "Project: ${OFFLINE_PROJECT_NAME:-$OFFLINE_PROJECT_ID} (${OFFLINE_PROJECT_ID})"
    echo "System: ${OFFLINE_SYSTEM_NAME:-$OFFLINE_SYSTEM_ID} (${OFFLINE_SYSTEM_ID})"
    echo ""
    echo "States:"
    STATE_LINES="$(_offline_list list-states --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" || true)"
    print_state_summary "$STATE_LINES"
    echo ""
    ACTION_LINES=$'open-cluster|Open cluster\nreference|Set/view reference structure\nadd-state|Add state (reference, existing topology, or new PDB)\nadd-pdb-ids|Add states from PDB IDs\nattach-traj|Attach trajectory / create replica\nalignment|Inspect alignment metadata\nset-labels|Edit state labels\ndelete-state|Delete state\nlist-clusters|List clusters\ncluster|Run clustering\nback|Back to systems'
    ACTION_ROW="$(offline_choose_one "System actions:" "$ACTION_LINES")"
    ACTION="$(printf "%s" "$ACTION_ROW" | awk -F'|' '{print $1}')"
    case "$ACTION" in
      open-cluster)
        CLUSTER_ROW="$(offline_select_cluster)"
        OFFLINE_CLUSTER_ID="$(printf "%s" "$CLUSTER_ROW" | awk -F'|' '{print $1}')"
        OFFLINE_CLUSTER_NAME="$(printf "%s" "$CLUSTER_ROW" | awk -F'|' '{print $2}')"
        OFFLINE_CLUSTER_PATH="$(printf "%s" "$CLUSTER_ROW" | awk -F'|' '{print $3}')"
        if [ -z "$OFFLINE_CLUSTER_ID" ]; then
          echo "No cluster selected."
        else
          export OFFLINE_CLUSTER_ID OFFLINE_CLUSTER_NAME OFFLINE_CLUSTER_PATH
          cluster_menu
        fi
        ;;
      add-state)
        ensure_env || return 0
        STATE_ID="$(prompt "State ID" "state_1")"
        STATE_NAME="$(prompt "State name" "$STATE_ID")"
        STATE_LABELS="$(prompt "State labels, comma separated (e.g. Antagonist,ZMA)" "")"
        PDB_PATH="$(prompt "PDB path (blank = reference topology, if configured)" "")"
        TRAJ_PATH="$(prompt "Trajectory path (optional; blank = PDB-only single frame)" "")"
        SLICE_SPEC="$(prompt "Frame slice start:stop:step (blank = full; number = step)" "")"
        HAS_REF="$(python -c 'import sys; from pathlib import Path; from phase.services.project_store import ProjectStore; print(int(bool(ProjectStore(Path(sys.argv[1])/"projects").get_system(sys.argv[2],sys.argv[3]).reference_pdb_file)))' "$OFFLINE_ROOT" "$OFFLINE_PROJECT_ID" "$OFFLINE_SYSTEM_ID")"
        RESID_SHIFT="0"; RES_SEL=""; CHAIN=""
        if [ "$HAS_REF" = "0" ]; then
          RESID_SHIFT="$(prompt "Legacy residue shift offset" "0")"
          RES_SEL="$(prompt "Legacy residue selection (optional)" "")"
        elif [ -n "$PDB_PATH" ]; then
          CHAIN="$(prompt "Target chain (blank = best sequence match)" "")"
        fi
        COPY_TRAJ="false"
        if [ -n "$TRAJ_PATH" ] && prompt_bool "Copy trajectory into shared data root (recommended for Docker)? (Y/n)" "Y"; then
          COPY_TRAJ="true"
        fi
        ensure_env || return 0
        CMD=(python -m phase.scripts.offline_system --root "$OFFLINE_ROOT" add-state \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --state-id "$STATE_ID" \
          --name "$STATE_NAME")
        IFS=',' read -r -a LABEL_VALUES <<< "$STATE_LABELS"
        for LABEL in "${LABEL_VALUES[@]}"; do [ -z "${LABEL// /}" ] || CMD+=(--label "$LABEL"); done
        if [ -n "$PDB_PATH" ]; then CMD+=(--pdb "$PDB_PATH"); else CMD+=(--use-reference); fi
        [ -z "$CHAIN" ] || CMD+=(--chain-id "$CHAIN")
        if [ -n "$TRAJ_PATH" ]; then
          CMD+=(--traj "$TRAJ_PATH")
        fi
        if [ "$COPY_TRAJ" = "true" ]; then
          CMD+=(--copy-traj)
        fi
        if [ -n "$SLICE_SPEC" ]; then
          CMD+=(--slice-spec "$SLICE_SPEC")
        fi
        if [ -n "$RES_SEL" ]; then
          CMD+=(--residue-selection "$RES_SEL")
        fi
        if [ -n "$RESID_SHIFT" ]; then
          CMD+=(--resid-shift "$RESID_SHIFT")
        fi
        if ! "${CMD[@]}"; then
          echo "Add state failed. Check paths and try again."
        fi
        pause
        ;;
      reference)
        ensure_env || return 0
        CMD=(python -m phase.scripts.offline_system --root "$OFFLINE_ROOT" reference --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID")
        REF="$(prompt "Reference PDB path (blank = view existing)" "")"
        if [ -n "$REF" ]; then
          CHAIN="$(prompt "Reference chain (blank = longest)" "")"
          SELECTION="$(prompt "Selection on reference" "protein")"
          CMD+=(--pdb "$REF" --selection "$SELECTION")
          [ -z "$CHAIN" ] || CMD+=(--chain-id "$CHAIN")
        fi
        "${CMD[@]}" || echo "Reference operation failed."
        pause
        ;;
      alignment)
        ensure_env || return 0
        python -m phase.scripts.offline_system --root "$OFFLINE_ROOT" alignments --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID"
        pause
        ;;
      add-pdb-ids)
        ensure_env || return 0
        IDS="$(prompt "PDB IDs (comma separated)" "")"
        CHAIN="$(prompt "Target chain (blank = automatic; identical chains need a choice)" "")"
        CMD=(python -m phase.scripts.offline_system --root "$OFFLINE_ROOT" add-pdb-ids --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" --pdb-ids "$IDS")
        [ -z "$CHAIN" ] || CMD+=(--chain-id "$CHAIN")
        if prompt_bool "Preview only? (Y/n)" "Y"; then CMD+=(--preview); fi
        "${CMD[@]}" || echo "Some PDB IDs failed; see per-ID results."
        pause
        ;;
      attach-traj)
        ensure_env || return 0
        STATE_ROW="$(offline_select_state_one)"
        STATE_ID="$(printf "%s" "$STATE_ROW" | awk -F'|' '{print $1}')"
        [ -n "$STATE_ID" ] || continue
        TRAJ_PATH="$(prompt "Trajectory path" "")"
        SLICE_SPEC="$(prompt "Frame slice (blank = all frames)" "")"
        CMD=(python -m phase.scripts.offline_system --root "$OFFLINE_ROOT")
        if prompt_bool "Create a new replica instead of replacing this state's trajectory? (Y/n)" "Y"; then
          NEW_ID="$(prompt "New state ID" "replica_2")"
          NEW_NAME="$(prompt "New state name" "$NEW_ID")"
          CMD+=(add-state --state-id "$NEW_ID" --name "$NEW_NAME" --source-state-id "$STATE_ID" --copy-traj)
        else
          CMD+=(attach-traj --state-id "$STATE_ID")
        fi
        CMD+=(--project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" --traj "$TRAJ_PATH")
        [ -z "$SLICE_SPEC" ] || CMD+=(--slice-spec "$SLICE_SPEC")
        "${CMD[@]}" || echo "Trajectory operation failed."
        pause
        ;;
      set-labels)
        ensure_env || return 0
        STATE_ROW="$(offline_select_state_one)"
        STATE_ID="$(printf "%s" "$STATE_ROW" | awk -F'|' '{print $1}')"
        [ -n "$STATE_ID" ] || continue
        python -c 'import sys; from pathlib import Path; from phase.services.project_store import ProjectStore; print("Current labels:", ", ".join(ProjectStore(Path(sys.argv[1])/"projects").get_system(sys.argv[2],sys.argv[3]).states[sys.argv[4]].labels) or "none")' "$OFFLINE_ROOT" "$OFFLINE_PROJECT_ID" "$OFFLINE_SYSTEM_ID" "$STATE_ID"
        STATE_LABELS="$(prompt "Replace labels, comma separated (blank clears all)" "")"
        CMD=(python -m phase.scripts.offline_system --root "$OFFLINE_ROOT" set-labels --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" --state-id "$STATE_ID")
        IFS=',' read -r -a LABEL_VALUES <<< "$STATE_LABELS"
        for LABEL in "${LABEL_VALUES[@]}"; do [ -z "${LABEL// /}" ] || CMD+=(--label "$LABEL"); done
        "${CMD[@]}"
        pause
        ;;
      delete-state)
        STATE_ROW="$(offline_select_state_one)"
        STATE_ID="$(printf "%s" "$STATE_ROW" | awk -F'|' '{print $1}')"
        STATE_NAME="$(printf "%s" "$STATE_ROW" | awk -F'|' '{print $2}')"
        if [ -z "$STATE_ID" ]; then
          echo "No state selected."
          pause
          continue
        fi
        if ! prompt_bool "Delete state '${STATE_NAME:-$STATE_ID}' and its files? (y/N)" "N"; then
          echo "Canceled."
          pause
          continue
        fi
        if ! python -m phase.scripts.offline_system --root "$OFFLINE_ROOT" delete-state \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID" \
          --state-id "$STATE_ID"; then
          echo "Delete state failed."
        fi
        pause
        ;;
      list-clusters)
        echo ""
        echo "Clusters:"
        CLUSTER_LINES="$(_offline_list list-clusters --project-id "$OFFLINE_PROJECT_ID" --system-id "$OFFLINE_SYSTEM_ID" || true)"
        print_simple_list "$CLUSTER_LINES"
        pause
        ;;
      cluster)
        ensure_env || return 0
        "${ROOT_DIR}/scripts/cluster_npz.sh" \
          --root "$OFFLINE_ROOT" \
          --project-id "$OFFLINE_PROJECT_ID" \
          --system-id "$OFFLINE_SYSTEM_ID"
        ;;
      back|"")
        return 0
        ;;
    esac
  done
}

offline_prompt_root "${DEFAULT_ROOT}"
phase_persist_data_root "$ROOT_DIR" "$OFFLINE_ROOT"
USE_SLUG_IDS="true"
project_menu
