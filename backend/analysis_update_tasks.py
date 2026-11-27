"""One-worker-compatible analysis updates with the standard job/progress contract."""
from datetime import datetime, timezone
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from rq import get_current_job
from phase.services.analysis_updates import execute_update
from phase.services.project_store import ProjectStore, _write_json


def run_analysis_update_job(identifier, dataset_ref, params):
    store = ProjectStore()
    job = get_current_job()
    project, system, cluster = (dataset_ref[k] for k in ('project_id', 'system_id', 'cluster_id'))
    path = store.ensure_results_directories(project, system)['jobs_dir'] / f'{identifier}.json'
    result = dict(job_id=identifier, status='started', system_reference=dataset_ref, params=params,
                  created_at=datetime.now(timezone.utc).isoformat())

    def progress(message, current, total):
        if job:
            job.meta.update(status=message, progress=min(99, int(95 * current / max(1, total))))
            job.save_meta()

    _write_json(path, result)
    try:
        result['results'] = execute_update(store, project, system, cluster,
            params['analysis_type'], params['analysis_id'], params['state_ids'], params['source_revision'], progress)
        result['status'] = 'finished'
        if job:
            job.meta.update(status='Complete', progress=100)
            job.save_meta()
        return result
    except Exception as exc:
        result.update(status='failed', error=str(exc))
        if job:
            job.meta.update(status=str(exc), error=str(exc))
            job.save_meta()
        raise
    finally:
        result['completed_at'] = datetime.now(timezone.utc).isoformat()
        _write_json(path, result)
