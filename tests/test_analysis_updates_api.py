import json
import os
from types import SimpleNamespace

import pytest

os.environ.setdefault('PHASE_DATA_ROOT', '/tmp/phase-benchmark-api-tests')
fastapi = pytest.importorskip('fastapi')
pytest.importorskip('httpx')
from fastapi.testclient import TestClient
from backend.api.v1.routes import analysis_updates as routes
from backend import analysis_update_tasks as tasks
from phase.services.analysis_updates import read_source
from tests.test_experimental_benchmark import store, run

BASE = '/projects/p/systems/s/metastable/clusters/c/analysis-updates'


@pytest.fixture
def client(store, monkeypatch):
    monkeypatch.setattr(routes, 'project_store', store)
    app = fastapi.FastAPI(); app.include_router(routes.router)
    queued = []
    class Queue:
        def enqueue(self, function, **kwargs):
            queued.append((function, kwargs))
            return SimpleNamespace(id=kwargs['job_id'])
    app.dependency_overrides[routes.get_queue] = lambda: Queue()
    with TestClient(app) as http:
        yield http, queued, store


def new_state(store):
    import numpy as np
    store.states['new'] = SimpleNamespace(name='New PDB', n_frames=1, descriptor_file='descriptor.npz', pdb_file='new.pdb')
    (store.root / 'new.pdb').write_text('static source')
    np.savez(store.root / 'new.npz', labels=[[0, 0, 0]], frame_state_ids=['new'])
    store.sample_entries.append({'sample_id': 'new', 'state_id': 'new', 'type': 'md_eval', 'path': 'new.npz'})


def test_check_then_enqueue_uses_exact_saved_revision_and_validates_missing_states(client):
    http, queued, store = client
    original = run(store)
    new_state(store)
    response = http.get(BASE)
    assert response.status_code == 200, response.text
    entry = response.json()['analyses'][0]
    assert entry['missing_states'][0]['name'] == 'New PDB'
    url = f"{BASE}/{original['analysis_type']}/{original['analysis_id']}"
    body = {'state_ids': ['new'], 'source_revision': entry['source_revision']}
    assert http.post(url, json=body).status_code == 200
    assert len(queued) == 1 and queued[0][0] == 'backend.analysis_update_tasks.run_analysis_update_job'
    assert queued[0][1]['args'][2]['state_ids'] == ['new']
    assert http.post(url, json={**body, 'state_ids': ['s0']}).status_code == 400
    assert http.post(url, json={**body, 'source_revision': 'stale'}).status_code == 400
    assert http.post(url, json={**body, 'state_ids': []}).status_code == 422
    assert http.post(BASE + '/unsupported/invalid', json=body).status_code == 400


def test_background_update_one_worker_progress_success_and_failure_preserve_original(client, monkeypatch):
    _, _, store = client
    original = run(store)
    directory = store.root / 'analyses' / original['analysis_type'] / original['analysis_id']
    before = (directory / 'analysis_metadata.json').read_bytes()
    new_state(store)
    monkeypatch.setattr(tasks, 'ProjectStore', lambda: store)
    job = SimpleNamespace(meta={}, save_meta=lambda: None)
    monkeypatch.setattr(tasks, 'get_current_job', lambda: job)
    reference = dict(project_id='p', system_id='s', cluster_id='c')
    params = dict(analysis_type=original['analysis_type'], analysis_id=original['analysis_id'],
                  state_ids=['new'], source_revision=read_source(directory)[1])
    result = tasks.run_analysis_update_job('update', reference, params)
    assert result['status'] == 'finished' and job.meta['progress'] == 100
    assert result['results']['state_ids'] == original['state_ids'] + ['new']
    assert before != (directory / 'analysis_metadata.json').read_bytes()
    assert result['results']['analysis_id'] == original['analysis_id']
    assert len(list(directory.parent.iterdir())) == 1
    assert json.loads((store.root / 'jobs/update.json').read_text())['status'] == 'finished'
    with pytest.raises(ValueError, match='changed'):
        tasks.run_analysis_update_job('failure', reference, {**params, 'source_revision': 'stale'})
    assert json.loads((store.root / 'jobs/failure.json').read_text())['status'] == 'failed'
    assert job.meta['error']
