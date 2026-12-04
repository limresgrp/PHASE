"""Comparative structural reports: setup choices, ordinary RQ jobs, compact results."""
import json
from pathlib import Path
import tempfile
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
from pydantic import BaseModel, Field

from backend.api.v1.common import project_store, get_queue
from backend.api.v1.routes.experimental_benchmarks import call
from phase.potts.comparative_report import report_directory, report_context, report_drilldown, export_report, preview_report_support
from phase.potts.comparative_interpretation import load_interpretation, identity_snapshot, pair_insights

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
    support_mode: Literal['common_support', 'raw'] = 'common_support'
    term_mode: Literal['both', 'nodes', 'edges'] = 'both'
    include_edges: bool = True
    declared_partition: bool = False
    state_samples: dict[str, str] = Field(default_factory=dict)
    assign_missing: bool = True


class PreviewRequest(BaseModel):
    cluster_id: str
    state_ids: list[str] = Field(min_length=2)
    axis: Axis
    term_mode: Literal['both', 'nodes', 'edges'] = 'both'


@router.post('/support-preview')
async def preview(project_id: str, system_id: str, payload: PreviewRequest):
    return await call(preview_report_support, project_store, project_id, system_id, payload.cluster_id,
                      payload.state_ids, payload.axis.model_dump() if hasattr(payload.axis, 'model_dump') else payload.axis.dict(), payload.term_mode)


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
async def result(project_id: str, system_id: str, analysis_id: str, cluster_id: str,
                 mutation_policy: Literal['include', 'exclude'] = 'include'):
    def read():
        report, arrays, _ = interpretation(project_id, system_id, cluster_id, analysis_id, mutation_policy)
        for pair in report['pairs']:
            pair['balance'] = pair_insights(report, arrays, pair['i'], pair['j'])
        return report
    return await call(read)


def interpretation(project, system, cluster, analysis, policy):
    directory = report_directory(project_store, project, system, cluster, analysis)
    identities = None
    if not (directory / 'residue_identities.json').is_file():
        saved = json.loads((directory / 'report_summary.json').read_text())
        import numpy as np
        with np.load(directory / 'analysis.npz', allow_pickle=False) as data:
            keys = data['residue_keys'].tolist()
        identities = identity_snapshot(project_store, project, system, saved['states'], keys)
    return load_interpretation(directory, identities=identities, mutation_policy=policy)


@router.get('/analyses/{analysis_id}/drilldown')
async def drilldown(project_id: str, system_id: str, analysis_id: str, cluster_id: str,
                    state_a_id: str, state_b_id: str, selection_id: str,
                    mutation_policy: Literal['include', 'exclude'] = 'include'):
    def read():
        directory = report_directory(project_store, project_id, system_id, cluster_id, analysis_id)
        return report_drilldown(directory, state_a_id, state_b_id, selection_id,
            interpretation=interpretation(project_id, system_id, cluster_id, analysis_id, mutation_policy))
    return await call(read)


@router.get('/analyses/{analysis_id}/download')
async def download(project_id: str, system_id: str, analysis_id: str, cluster_id: str,
                   state_a_id: str | None = None, state_b_id: str | None = None,
                   selection_id: str | None = None, mutation_policy: Literal['include', 'exclude'] = 'include'):
    def prepare():
        directory = report_directory(project_store, project_id, system_id, cluster_id, analysis_id)
        with tempfile.NamedTemporaryFile(suffix='.zip', delete=False) as stream:
            path = Path(stream.name)
        try:
            export_report(directory, path, state_a_id=state_a_id,
                          state_b_id=state_b_id, selection_id=selection_id,
                          interpretation=interpretation(project_id, system_id, cluster_id, analysis_id, mutation_policy))
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        return path
    path = await call(prepare)
    return FileResponse(path, media_type='application/zip', filename=f'comparative-report-{analysis_id}.zip',
                        background=BackgroundTask(path.unlink, missing_ok=True))
