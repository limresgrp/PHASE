"""State-coverage checks and background extension of existing analyses."""
import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from backend.api.v1.common import project_store, get_queue
from backend.api.v1.routes.experimental_benchmarks import call
from phase.services.analysis_updates import list_state_coverage, prepare_update

router = APIRouter(prefix='/projects/{project_id}/systems/{system_id}/metastable/clusters/{cluster_id}/analysis-updates')


class UpdateRequest(BaseModel):
    state_ids: list[str] = Field(min_length=1)
    source_revision: str


@router.get('')
async def coverage(project_id: str, system_id: str, cluster_id: str):
    return await call(list_state_coverage, project_store, project_id, system_id, cluster_id)


@router.post('/{analysis_type}/{analysis_id}')
async def submit(project_id: str, system_id: str, cluster_id: str, analysis_type: str, analysis_id: str,
                 payload: UpdateRequest, queue=Depends(get_queue)):
    await call(prepare_update, project_store, project_id, system_id, cluster_id, analysis_type,
               analysis_id, payload.state_ids, payload.source_revision)
    identifier = str(uuid.uuid4())
    reference = dict(project_id=project_id, system_id=system_id, cluster_id=cluster_id)
    params = dict(analysis_type=analysis_type, analysis_id=analysis_id,
                  state_ids=payload.state_ids, source_revision=payload.source_revision)
    job = await call(queue.enqueue, 'backend.analysis_update_tasks.run_analysis_update_job',
                     args=(identifier, reference, params), job_id=f'analysis-update-{identifier}',
                     job_timeout='24h', result_ttl=86400)
    return {'status': 'queued', 'job_id': job.id}
