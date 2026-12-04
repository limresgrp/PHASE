"""Job startup failures must be visible even when task metadata is empty."""
import os
from types import SimpleNamespace

import pytest

os.environ.setdefault('PHASE_DATA_ROOT', '/tmp/phase-job-status-tests')
fastapi = pytest.importorskip('fastapi')
pytest.importorskip('httpx')
from fastapi.testclient import TestClient
from backend.api.v1.routes import jobs


@pytest.mark.parametrize('status,meta,result,traceback,expected', [
    ('failed', {}, None, 'Traceback (most recent call last):\nModuleNotFoundError: missing task module\n',
     'ModuleNotFoundError: missing task module'),
    ('failed', {'error': 'Invalid support'}, None, 'ValueError: fallback', 'Invalid support'),
    ('failed', {}, {'error': 'Invalid labels'}, '', 'Invalid labels'),
    ('stopped', {}, None, '', 'Job stopped; check the worker logs for details.'),
    ('canceled', {}, None, '', 'Job canceled; check the worker logs for details.'),
])
def test_failed_status_reports_task_or_startup_error(monkeypatch, status, meta, result, traceback, expected):
    job = SimpleNamespace(get_status=lambda: status, meta=meta, result=result, exc_info=traceback)
    monkeypatch.setattr(jobs, 'get_queue', lambda request: SimpleNamespace(connection=None))
    monkeypatch.setattr(jobs.Job, 'fetch', lambda *args, **kwargs: job)
    app = fastapi.FastAPI()
    app.include_router(jobs.router)
    with TestClient(app) as client:
        response = client.get('/job/status/test-job')
    assert response.status_code == 200
    assert response.json()['error'] == expected
    assert response.json()['meta'] == meta


def test_finished_status_preserves_result_without_error(monkeypatch):
    job = SimpleNamespace(get_status=lambda: 'finished', meta={}, result={'results': {'analysis_id': 'saved'}})
    monkeypatch.setattr(jobs, 'get_queue', lambda request: SimpleNamespace(connection=None))
    monkeypatch.setattr(jobs.Job, 'fetch', lambda *args, **kwargs: job)
    app = fastapi.FastAPI()
    app.include_router(jobs.router)
    with TestClient(app) as client:
        response = client.get('/job/status/test-job').json()
    assert response['result'] == job.result
    assert 'error' not in response
