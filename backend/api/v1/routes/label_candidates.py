"""Paged candidate discovery results and single-worker background execution."""
from pathlib import Path
from typing import Literal
import shutil
import tempfile
import uuid

from fastapi import APIRouter, Depends, Query, HTTPException
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
from pydantic import BaseModel, Field

from backend.api.v1.common import project_store, get_queue
from backend.api.v1.routes.experimental_benchmarks import call
from phase.workflows.label_candidates import (context, load_features, analysis_directory,
                                              read_result, term_detail, structure_network, automatic_candidates, export)
from phase.services.state_labels import resolve_pair

router = APIRouter(prefix='/projects/{project_id}/systems/{system_id}/label-candidates')


class Source(BaseModel):
    analysis_type: Literal['comparative_structural_report', 'experimental_structure_benchmark']
    analysis_id: uuid.UUID
    axis_index: int = Field(default=0, ge=0)


class Annotation(BaseModel):
    residue_key: str
    motif: str = Field(min_length=1, max_length=200)
    source: str = Field(min_length=1, max_length=2000)
    url: str | None = None


class CandidateRequest(BaseModel):
    class Config:
        extra = 'forbid'
    cluster_id: str
    sources: list[Source] = Field(min_length=1, max_length=12)
    state_ids: list[str] = Field(default_factory=list, max_length=500)
    state_label_pair: list[str] | None = Field(default=None, min_length=2, max_length=2)
    overlap_policy: Literal['error', 'exclude'] = 'error'
    scheme_id: str | None = None
    labels: dict[str, str] | None = None
    target: str | None = None
    reference: str | None = None
    comparison_mode: Literal['single', 'one_vs_rest', 'pairwise'] = 'single'
    support_mode: Literal['common_support', 'raw'] = 'common_support'
    term_mode: Literal['both', 'nodes', 'edges'] = 'both'
    permutations: int = Field(default=5000, ge=1, le=100000)
    stability_repeats: int = Field(default=200, ge=0, le=1000)
    min_coverage: float = Field(default=.8, ge=0, le=1, allow_inf_nan=False)
    module_distance: float = Field(default=.4, ge=0, le=2, allow_inf_nan=False)
    seed: int = Field(default=0, ge=0)
    contexts: dict[str, str] | None = None
    cv_groups: dict[str, str] | None = None
    restrict_permutations: bool = False
    predictive: bool = True
    name: str | None = None
    annotations: list[Annotation] = Field(default_factory=list, max_length=1000)


def params(payload):
    # JSON mode keeps UUID strings compatible with RQ and the offline config format.
    import json
    return json.loads(payload.model_dump_json() if hasattr(payload, 'model_dump_json') else payload.json())


def resolve_request(payload, system):
    p = params(payload)
    if payload.state_label_pair:
        if payload.scheme_id or payload.labels or payload.comparison_mode != 'single':
            raise ValueError('Choose state labels, not a per-analysis scheme; one label pair is run at a time.')
        snapshot = resolve_pair(system, payload.state_label_pair, payload.overlap_policy)
        if payload.state_ids and set(payload.state_ids) != set(snapshot['state_ids']):
            raise ValueError('All states with either label are included automatically; partial membership is not allowed.')
        if any(sum(value == tag for value in snapshot['labels'].values()) < 3 for tag in snapshot['categories']):
            raise ValueError('Candidate discovery needs at least 3 states per selected label.')
        p.update(state_ids=snapshot['state_ids'], state_label_snapshot=snapshot)
    elif bool(payload.scheme_id) == bool(payload.labels):
        raise ValueError('Choose two state labels.')
    if len(p['state_ids']) < 6:
        raise ValueError('Candidate discovery needs at least 6 states, with at least 3 per label.')
    return p


@router.get('/context')
async def choices(project_id: str, system_id: str, cluster_id: str):
    return await call(context, project_store, project_id, system_id, cluster_id)


@router.post('/preview')
async def preview(project_id: str, system_id: str, payload: CandidateRequest):
    def read():
        p = resolve_request(payload, project_store.get_system(project_id, system_id))
        X, features, _, axes, _, _ = load_features(project_store, project_id, system_id, p['cluster_id'], p['sources'], p['state_ids'], p['support_mode'], p['term_mode'])
        import numpy as np
        return dict(n_states=len(X), n_features=len(features), complete_features=int(np.isfinite(X).all(axis=0).sum()),
                    nodes=sum(f['term_type'] == 'node' for f in features), edges=sum(f['term_type'] == 'edge' for f in features), axes=axes)
    return await call(read)


@router.post('/analyses')
async def submit(project_id: str, system_id: str, payload: CandidateRequest, queue=Depends(get_queue)):
    system = await call(project_store.get_system, project_id, system_id)
    await call(project_store.get_cluster_entry, project_id, system_id, payload.cluster_id)
    p = await call(resolve_request, payload, system)
    if len(set(p['state_ids'])) != len(p['state_ids']) or not set(p['state_ids']) <= set(system.states):
        raise HTTPException(400, 'Choose distinct existing states.')
    cluster = p.pop('cluster_id')
    identifier = str(uuid.uuid4())
    job = await call(queue.enqueue, 'backend.label_candidate_tasks.run_label_candidate_job',
        args=(identifier, dict(project_id=project_id, system_id=system_id, cluster_id=cluster), p),
        job_id=f'label-candidates-{identifier}', job_timeout='24h', result_ttl=86400)
    return dict(status='queued', job_id=job.id)


@router.get('/analyses/{identifier}')
async def result(project_id: str, system_id: str, identifier: str, cluster_id: str):
    return await call(lambda: read_result(analysis_directory(project_store, project_id, system_id, cluster_id, identifier)))


@router.get('/analyses/{identifier}/terms')
async def terms(project_id: str, system_id: str, identifier: str, cluster_id: str,
                comparison_id: str, term_type: Literal['node', 'edge'] | None = None, axis: int | None = None,
                module_id: str | None = None, selection_id: str | None = None,
                max_q: float | None = Query(default=None, ge=0, le=1), min_effect: float = Query(default=0, ge=0, le=1),
                min_support: float = Query(default=0, ge=0, le=1),
                exclude_mutations: bool = False, offset: int = Query(default=0, ge=0), limit: int = Query(default=50, ge=1, le=200)):
    return await call(lambda: read_result(analysis_directory(project_store, project_id, system_id, cluster_id, identifier),
        comparison_id=comparison_id, term_type=term_type, axis=axis, module_id=module_id, selection_id=selection_id,
        max_q=max_q, min_effect=min_effect, min_support=min_support, exclude_mutations=exclude_mutations, offset=offset, limit=limit))


@router.get('/analyses/{identifier}/term')
async def detail(project_id: str, system_id: str, identifier: str, cluster_id: str, comparison_id: str, feature_id: str):
    return await call(lambda: term_detail(analysis_directory(project_store, project_id, system_id, cluster_id, identifier), comparison_id, feature_id))


@router.get('/analyses/{identifier}/network')
async def network(project_id: str, system_id: str, identifier: str, cluster_id: str, comparison_id: str,
                  axis: int = Query(ge=0), term_type: Literal['node', 'edge'] | None = None,
                  module_id: str | None = None, selection_id: str | None = None,
                  max_q: float | None = Query(default=None, ge=0, le=1), min_effect: float = Query(default=0, ge=0, le=1),
                  min_support: float = Query(default=0, ge=0, le=1), exclude_mutations: bool = False):
    return await call(lambda: structure_network(analysis_directory(project_store, project_id, system_id, cluster_id, identifier),
        comparison_id, axis, term_type=term_type, module_id=module_id, selection_id=selection_id,
        max_q=max_q, min_effect=min_effect, min_support=min_support, exclude_mutations=exclude_mutations))


@router.delete('/analyses/{identifier}')
async def delete(project_id: str, system_id: str, identifier: str, cluster_id: str):
    def remove():
        directory = analysis_directory(project_store, project_id, system_id, cluster_id, identifier)
        if not (directory / 'analysis_metadata.json').is_file():
            raise FileNotFoundError('Analysis not found.')
        shutil.rmtree(directory)
        return dict(status='deleted')
    return await call(remove)


@router.get('/analyses/{identifier}/automatic')
async def automatic(project_id: str, system_id: str, identifier: str, cluster_id: str, comparison_id: str,
                    min_effect: float = Query(default=.5, ge=0, le=1), min_recurrence: float = Query(default=1., ge=0, le=1),
                    max_q: float = Query(default=.05, ge=0, le=1), min_stability: float = Query(default=0, ge=0, le=1),
                    min_loo: float = Query(default=0, ge=0, le=1), term_type: Literal['node', 'edge'] | None = None,
                    selection_id: str | None = None, exclude_mutations: bool = False, exploratory: bool = False):
    return await call(lambda: automatic_candidates(analysis_directory(project_store, project_id, system_id, cluster_id, identifier),
        comparison_id, min_effect=min_effect, min_recurrence=min_recurrence, max_q=max_q,
        min_stability=min_stability, min_loo=min_loo, term_type=term_type, selection_id=selection_id,
        exclude_mutations=exclude_mutations, exploratory=exploratory))


@router.get('/analyses/{identifier}/download')
async def download(project_id: str, system_id: str, identifier: str, cluster_id: str):
    def prepare():
        directory = analysis_directory(project_store, project_id, system_id, cluster_id, identifier)
        if not (directory / 'candidate_report.json').is_file():
            raise FileNotFoundError('Analysis not found.')
        with tempfile.NamedTemporaryFile(suffix='.zip', delete=False) as file:
            destination = Path(file.name)
        try:
            export(directory, destination)
        except BaseException:
            destination.unlink(missing_ok=True); raise
        return destination
    path = await call(prepare)
    return FileResponse(path, media_type='application/zip', filename=f'label-candidates-{identifier}.zip', background=BackgroundTask(path.unlink, missing_ok=True))
