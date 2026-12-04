import os
from types import SimpleNamespace

import pytest

os.environ.setdefault('PHASE_DATA_ROOT', '/tmp/phase-comparative-api-tests')
fastapi = pytest.importorskip('fastapi')
pytest.importorskip('httpx')
from fastapi.testclient import TestClient
from backend.api.v1.routes import comparative_report as routes
from backend import comparative_report_tasks as tasks
from tests.test_experimental_benchmark import store
from tests.test_comparative_report import prepared

BASE = '/projects/p/systems/s/comparative-reports'


@pytest.fixture
def client(prepared, monkeypatch):
    monkeypatch.setattr(routes, 'project_store', prepared)
    app = fastapi.FastAPI(); app.include_router(routes.router)
    queued = []
    class Queue:
        def enqueue(self, function, **params):
            queued.append((function, params))
            return SimpleNamespace(id=params['job_id'])
    app.dependency_overrides[routes.get_queue] = lambda: Queue()
    with TestClient(app) as http:
        yield http, queued, prepared


def body():
    return dict(cluster_id='c', state_ids=['s0', 's1', 's2'], axis={'model_a_id': 'a', 'model_b_id': 'b'}, selection_ids=['left'])


def test_context_and_missing_dependencies_submit_only_one_background_job(client):
    http, queued, store = client
    context = http.get(BASE + '/context?cluster_id=c')
    assert context.status_code == 200, context.text
    assert len(context.json()['states']) == 4
    assert len(context.json()['selections']) == 2
    submitted = http.post(BASE + '/analyses', json=body())
    assert submitted.status_code == 200, submitted.text
    assert len(queued) == 1 and queued[0][0] == 'backend.comparative_report_tasks.run_report_job'
    assert queued[0][1]['args'][2]['support_mode'] == 'common_support'
    assert not list(store.root.glob('analyses/comparative_structural_report/*'))


@pytest.mark.parametrize('change', [{'state_ids': ['s0']}, {'state_ids': ['s0', 's0']}, {'state_ids': ['s0', 'unknown']},
    {'selection_ids': ['absent']}, {'axis': {'model_a_id': 'a', 'model_b_id': 'a'}}, {'support_mode': 'invalid'}])
def test_invalid_requests_do_not_enqueue(client, change):
    http, queued, _ = client
    assert http.post(BASE + '/analyses', json={**body(), **change}).status_code in (400, 422)
    assert not queued


def test_single_worker_progress_result_roundtrip_and_failures(client, monkeypatch):
    http, _, store = client
    monkeypatch.setattr(tasks, 'ProjectStore', lambda: store)
    job = SimpleNamespace(meta={}, save_meta=lambda: None)
    monkeypatch.setattr(tasks, 'get_current_job', lambda: job)
    params = body(); params.pop('cluster_id')
    reference = dict(project_id='p', system_id='s', cluster_id='c')
    result = tasks.run_report_job('job', reference, params)
    assert result['status'] == 'finished' and job.meta['progress'] == 100
    response = http.get(f"{BASE}/analyses/{result['results']['analysis_id']}?cluster_id=c")
    assert response.status_code == 200, response.text
    assert len(response.json()['pairs']) == 3
    assert response.json()['caveat']
    assert 'term_contributions' not in response.json()
    with pytest.raises(ValueError):
        tasks.run_report_job('failure', reference, {**params, 'state_ids': ['s0']})
    assert job.meta['error']
    assert http.get(BASE + '/analyses/not-a-uuid?cluster_id=c').status_code == 400


def test_health_cleanup_treats_report_inputs_as_required_dependencies():
    from backend.api.v1.analysis_cleanup import _analysis_is_orphan
    meta = {'analysis_type': 'comparative_structural_report', 'state_ids': ['s0', 's1'],
            'sample_ids': ['s0', 's1'], 'model_ids': ['a', 'b'], 'selection_ids': ['saved-selection']}
    assert not _analysis_is_orphan(meta, {'s0', 's1'}, {'a', 'b'}, {'s0', 's1'})
    assert _analysis_is_orphan(meta, {'s0'}, {'a', 'b'}, {'s0', 's1'})
    assert _analysis_is_orphan(meta, {'s0', 's1'}, {'a'}, {'s0', 's1'})
    assert _analysis_is_orphan(meta, {'s0', 's1'}, {'a', 'b'}, {'s0'})


def test_drilldown_download_and_validation_for_existing_report(client):
    import io
    import zipfile
    from tests.test_comparative_report import build
    http, queued, store = client
    meta = build(store)
    base = f"{BASE}/analyses/{meta['analysis_id']}"
    focus = dict(cluster_id='c', state_a_id='s0', state_b_id='s1', selection_id='left')
    detail = http.get(base + '/drilldown', params=focus)
    assert detail.status_code == 200, detail.text
    assert detail.json()['nodes'][0]['label'] == 'SER_2'
    assert len(detail.json()['residue_keys']) == 3
    response = http.get(base + '/download', params=focus)
    assert response.status_code == 200 and response.headers['content-type'] == 'application/zip'
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        assert 'residue_contributions.csv' in archive.namelist()
        assert 'edge_contributions.csv' in archive.namelist()
    response = http.get(base + '/download', params={'cluster_id': 'c'})
    assert response.status_code == 200
    assert not queued
    for endpoint in ('/drilldown', '/download'):
        response = http.get(base + endpoint, params={**focus, 'selection_id': 'unknown'})
        assert response.status_code == 400, response.text
    assert http.get(base + '/download', params={'cluster_id': 'c', 'state_a_id': 's0'}).status_code == 400
    assert http.get(BASE + '/analyses/00000000-0000-0000-0000-000000000000/download?cluster_id=c').status_code == 404


def test_support_preview_and_raw_submission(client):
    http, queued, store = client
    request = body()
    response = http.post(BASE + '/support-preview', json={k: v for k, v in request.items() if k != 'selection_ids'})
    assert response.status_code == 200, response.text
    assert response.json()['exact'] is True
    assert response.json()['total_nodes'] == 3
    assert response.json()['support_state_ids'] == ['s0', 's1', 's2']
    response = http.post(BASE + '/analyses', json={**request, 'support_mode': 'raw', 'term_mode': 'edges'})
    assert response.status_code == 200, response.text
    assert queued[-1][1]['args'][2]['support_mode'] == 'raw'
    assert queued[-1][1]['args'][2]['term_mode'] == 'edges'


def test_preview_marks_missing_assignments_as_upper_bound_without_assigning(client):
    http, queued, store = client
    store.sample_entries = [s for s in store.sample_entries if s.get('state_id') != 's1']
    request = body(); request.pop('selection_ids')
    response = http.post(BASE + '/support-preview', json=request)
    assert response.status_code == 200, response.text
    assert response.json()['exact'] is False
    assert 'upper bound' in response.json()['message']
    assert not queued


def test_interpretation_projection_global_drilldown_and_mutation_policy(client):
    import json
    from tests.test_comparative_report import build
    http, queued, store = client
    meta = build(store)
    root = store.root / 'analyses' / meta['analysis_type'] / meta['analysis_id']
    identities = {sid: [dict(key='res_2_SER', reference_name='SER', actual_name='ALA' if sid == 's2' else 'SER',
                            target_identity='A:2', mutated=sid == 's2')] for sid in ['s0', 's1', 's2']}
    (root / 'residue_identities.json').write_text(json.dumps(identities))
    from phase.potts.comparative_report import _digest
    summary = json.loads((root / 'report_summary.json').read_text())
    summary['metadata']['residue_identity_sha256'] = _digest(identities)
    (root / 'report_summary.json').write_text(json.dumps(summary))
    endpoint = f"{BASE}/analyses/{meta['analysis_id']}"
    result = http.get(endpoint, params=dict(cluster_id='c', mutation_policy='exclude'))
    assert result.status_code == 200, result.text
    report = result.json()
    assert report['identity_qc']['mutated_keys'] == ['res_2_SER']
    assert report['pairs'][0]['balance']['total']['supported'] >= 0
    assert report['local_similarity']['term_count'] == report['common_nodes'] + report['common_edges']
    detail = http.get(endpoint + '/drilldown', params=dict(cluster_id='c', state_a_id='s0', state_b_id='s1', selection_id='_global', mutation_policy='exclude'))
    assert detail.status_code == 200, detail.text
    node = detail.json()['nodes'][0]
    assert node['sequence_excluded'] and node['delta'] is None
    assert node['identity']['first']['actual_name'] == 'SER'
    assert http.get(endpoint, params=dict(cluster_id='c', mutation_policy='bad')).status_code == 422
    assert not queued
