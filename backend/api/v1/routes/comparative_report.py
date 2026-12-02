"""Comparative structural reports: setup choices, ordinary RQ jobs, compact results."""
import json
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from backend.api.v1.common import project_store, get_queue
from backend.api.v1.routes.experimental_benchmarks import call
from phase.potts.comparative_report import ANALYSIS_TYPE, cluster_directory, report_context

router = APIRouter(prefix='/projects/{project_id}/systems/{system_id}/comparative-reports')


class Axis(BaseModel):
    model_a_id: str
    model_b_id: str
    display_name: str | None = None


class ReportRequest(BaseModel):
    class Config:
        extra = 'forbid'

    cluster_id: str
    state_ids: list[str] = Field(min_length=2)
    selection_ids: list[str] = Field(min_length=1)
    axis: Axis
    score_mode: Literal['common_support'] = 'common_support'
    include_edges: bool = True
    declared_partition: bool = False
    state_samples: dict[str, str] = Field(default_factory=dict)
    assign_missing: bool = True


@router.get('/context')
async def context(project_id: str, system_id: str, cluster_id: str):
    return await call(report_context, project_store, project_id, system_id, cluster_id)


@router.post('/analyses')
async def submit(project_id: str, system_id: str, payload: ReportRequest, queue=Depends(get_queue)):
    choices = await call(report_context, project_store, project_id, system_id, payload.cluster_id)
    states = {s['state_id']: s for s in choices['states']}
    if len(set(payload.state_ids)) != len(payload.state_ids) or not set(payload.state_ids) <= set(states):
        raise HTTPException(400, 'Select distinct states in this system.')
    if any(states[s]['n_frames'] != 1 or not states[s]['mapping_ready'] for s in payload.state_ids):
        raise HTTPException(400, 'Use mapped PDB-only states with exactly one frame.')
    models = {m['model_id'] for m in choices['models']}
    if payload.axis.model_a_id == payload.axis.model_b_id or not {payload.axis.model_a_id, payload.axis.model_b_id} <= models:
        raise HTTPException(400, 'Select two different full endpoint models in this cluster.')
    if len(set(payload.selection_ids)) != len(payload.selection_ids) or not set(payload.selection_ids) <= {s['selection_id'] for s in choices['selections']}:
        raise HTTPException(400, 'Choose distinct compatible residue selections.')
    identifier = str(uuid.uuid4())
    params = payload.model_dump() if hasattr(payload, 'model_dump') else payload.dict()
    cluster_id = params.pop('cluster_id')
    job = await call(queue.enqueue, 'backend.comparative_report_tasks.run_report_job',
                     args=(identifier, dict(project_id=project_id, system_id=system_id, cluster_id=cluster_id), params),
                     job_id=f'comparative-report-{identifier}', job_timeout='24h', result_ttl=86400)
    return {'status': 'queued', 'job_id': job.id}


@router.get('/analyses/{analysis_id}')
async def result(project_id: str, system_id: str, analysis_id: str, cluster_id: str):
    def read():
        directory = cluster_directory(project_store, project_id, system_id, cluster_id)
        path = directory / 'analyses' / ANALYSIS_TYPE / str(uuid.UUID(analysis_id)) / 'report_summary.json'
        return json.loads(path.read_text())
    return await call(read)
