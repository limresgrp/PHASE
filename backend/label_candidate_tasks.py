"""One ordinary RQ job; no nested worker dependencies or Potts energy fitting."""
from datetime import datetime, timezone
from pathlib import Path
import sys

# RQ puts its working directory after site-packages; prefer mounted sources.
REPO_ROOT = str(Path(__file__).resolve().parents[1])
if not sys.path or sys.path[0] != REPO_ROOT:
    sys.path.insert(0, REPO_ROOT)

from rq import get_current_job

from phase.services.project_store import ProjectStore, _write_json
from phase.workflows.label_candidates import build, ANALYSIS_TYPE


def run_label_candidate_job(identifier, dataset_ref, params):
    store = ProjectStore()
    project, system, cluster = (dataset_ref[key] for key in ['project_id', 'system_id', 'cluster_id'])
    job = get_current_job()
    path = store.ensure_results_directories(project, system)['jobs_dir'] / f'{identifier}.json'
    result = dict(job_id=identifier, analysis_type=ANALYSIS_TYPE, status='started', params=params,
                  system_reference=dataset_ref, created_at=datetime.now(timezone.utc).isoformat())
    def progress(message, current, total):
        if job:
            job.meta.update(status=message, progress=int(95 * current / max(1, total))); job.save_meta()
    _write_json(path, result)
    try:
        result['results'] = build(store, project, system, cluster, progress_callback=progress, **params)
        result['status'] = 'finished'
        if job:
            job.meta.update(status='Complete', progress=100); job.save_meta()
        return result
    except Exception as exc:
        result.update(status='failed', error=str(exc))
        if job:
            job.meta.update(status=str(exc), error=str(exc)); job.save_meta()
        raise
    finally:
        result['completed_at'] = datetime.now(timezone.utc).isoformat()
        _write_json(path, result)
