import io
from types import SimpleNamespace
import os
import zipfile

import pytest
os.environ.setdefault('PHASE_DATA_ROOT', '/tmp/phase-label-candidate-tests')
fastapi = pytest.importorskip('fastapi')
pytest.importorskip('httpx')
from fastapi.testclient import TestClient
from backend.api.v1.routes import label_candidates as routes
from backend import label_candidate_tasks as tasks
from phase.workflows.label_candidates import build
from tests.test_label_candidate_workflow import dataset

BASE = '/projects/p/systems/s/label-candidates'


@pytest.fixture
def api(dataset, monkeypatch):
    store, config, root = dataset
    monkeypatch.setattr(routes, 'project_store', store)
    app = fastapi.FastAPI(); app.include_router(routes.router)
    queued = []
    class Queue:
        def enqueue(self, function, **kwargs):
            queued.append((function, kwargs)); return SimpleNamespace(id=kwargs['job_id'])
    app.dependency_overrides[routes.get_queue] = lambda: Queue()
    with TestClient(app) as client:
        yield client, queued, store, config, root


def test_context_preview_and_single_worker_enqueue(api):
    client, queued, store, config, _ = api
    assert client.get(BASE + '/context?cluster_id=c').json()['sources']
    body = {**config, 'cluster_id': 'c'}
    preview = client.post(BASE + '/preview', json=body)
    assert preview.status_code == 200, preview.text
    assert preview.json()['n_features'] == 3
    submitted = client.post(BASE + '/analyses', json=body)
    assert submitted.status_code == 200, submitted.text
    assert len(queued) == 1 and queued[0][0] == 'backend.label_candidate_tasks.run_label_candidate_job'
    assert isinstance(queued[0][1]['args'][2]['sources'][0]['analysis_id'], str)
    assert client.post(BASE + '/analyses', json={**body, 'state_ids': ['s0'] * 6}).status_code == 400
    assert client.post(BASE + '/analyses', json={**body, 'permutations': 0}).status_code == 422


def test_paged_results_details_zip_and_delete_do_not_modify_sources(api):
    client, queued, store, config, root = api
    meta = build(store, 'p', 's', 'c', **config)
    endpoint = f"{BASE}/analyses/{meta['analysis_id']}"
    summary = client.get(endpoint, params={'cluster_id': 'c'})
    assert summary.status_code == 200 and 'terms' not in summary.json()
    page = client.get(endpoint + '/terms', params=dict(cluster_id='c', comparison_id='comparison-0', limit=1))
    assert page.status_code == 200 and len(page.json()['terms']) == 1
    feature = page.json()['terms'][0]['feature_id']
    network = client.get(endpoint + '/network', params=dict(cluster_id='c', comparison_id='comparison-0', axis=0))
    assert network.status_code == 200, network.text
    assert network.json()['residue_keys'] == ['res_2', 'res_3', 'res_4']
    assert network.json()['total'] > len(page.json()['terms'])
    assert network.json()['mutations']['s0'][0]['actual_name'] == 'ALA'
    invalid = client.get(endpoint + '/network', params=dict(cluster_id='c', comparison_id='missing', axis=0))
    assert invalid.status_code == 400
    automatic = client.get(endpoint + '/automatic', params=dict(cluster_id='c', comparison_id='comparison-0'))
    assert automatic.status_code == 200 and automatic.json()['supported_count'] == 0
    assert automatic.json()['single_axis']
    exploratory = client.get(endpoint + '/automatic', params=dict(cluster_id='c', comparison_id='comparison-0', exploratory=True))
    assert exploratory.status_code == 200 and exploratory.json()['total'] > 0
    assert client.get(endpoint + '/automatic', params=dict(cluster_id='c', comparison_id='comparison-0', min_effect=2)).status_code == 422
    detail = client.get(endpoint + '/term', params=dict(cluster_id='c', comparison_id='comparison-0', feature_id=feature))
    assert detail.status_code == 200 and len(detail.json()['values']) == 6
    download = client.get(endpoint + '/download?cluster_id=c')
    assert download.status_code == 200 and download.headers['content-type'] == 'application/zip'
    with zipfile.ZipFile(io.BytesIO(download.content)) as bundle:
        assert 'candidate_report.json' in bundle.namelist()
    assert client.delete(endpoint + '?cluster_id=c').status_code == 200
    assert client.get(endpoint + '?cluster_id=c').status_code == 404
    source = root / 'analyses' / config['sources'][0]['analysis_type'] / config['sources'][0]['analysis_id']
    assert (source / 'analysis.npz').is_file()
    assert not queued


def test_worker_records_progress_and_failure_without_nested_queue(api, monkeypatch):
    _, _, store, config, root = api
    store.ensure_results_directories = lambda *args: {'jobs_dir': root / 'jobs'}
    job = SimpleNamespace(meta={}, save_meta=lambda: None)
    monkeypatch.setattr(tasks, 'ProjectStore', lambda: store)
    monkeypatch.setattr(tasks, 'get_current_job', lambda: job)
    reference = dict(project_id='p', system_id='s', cluster_id='c')
    result = tasks.run_label_candidate_job('success', reference, config)
    assert result['status'] == 'finished' and job.meta['progress'] == 100
    with pytest.raises(ValueError):
        tasks.run_label_candidate_job('failure', reference, {**config, 'state_ids': ['s0']})
    assert job.meta['error']


def test_cleanup_tracks_candidate_state_model_and_sample_dependencies():
    from backend.api.v1.analysis_cleanup import _analysis_is_orphan
    meta = dict(analysis_type='label_candidate_discovery', state_ids=['s0', 's1'], model_ids=['a', 'b'], sample_ids=['assigned'])
    assert not _analysis_is_orphan(meta, {'assigned'}, {'a', 'b'}, {'s0', 's1'})
    assert _analysis_is_orphan(meta, {'assigned'}, {'a', 'b'}, {'s0'})
    assert _analysis_is_orphan(meta, {'assigned'}, {'a'}, {'s0', 's1'})
    assert _analysis_is_orphan(meta, set(), {'a', 'b'}, {'s0', 's1'})


def test_tag_pair_submission_freezes_all_state_membership(api):
    client, queued, store, config, _ = api
    system = store.get_system('p', 's')
    system.label_catalog = ['A', 'B', 'ligand']
    for i, state in enumerate(system.states.values()):
        state.labels = ['A' if i < 3 else 'B', 'ligand'] if i < 6 else []
    body = {k: v for k, v in config.items() if k not in ('labels', 'state_ids', 'target', 'reference')}
    body.update(cluster_id='c', state_label_pair=['A', 'B'])
    response = client.post(BASE + '/analyses', json=body)
    assert response.status_code == 200, response.text
    submitted = queued[0][1]['args'][2]
    assert submitted['state_ids'] == [f's{i}' for i in range(6)]
    assert submitted['state_label_snapshot']['state_labels']['s0'] == ['A', 'ligand']
    system.states['s6'].labels = ['A']
    assert len(submitted['state_ids']) == 6
    partial = client.post(BASE + '/analyses', json={**body, 'state_ids': [f's{i}' for i in range(6)]})
    assert partial.status_code == 400 and 'partial' in partial.text
