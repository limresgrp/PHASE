import os
os.environ.setdefault('PHASE_DATA_ROOT', '/tmp/phase-state-label-tests')

import pytest
fastapi = pytest.importorskip('fastapi')
from fastapi.testclient import TestClient
from backend.api.v1.routes import states as routes
from tests.test_state_labels import store

BASE = '/projects/p/systems/s'


def test_state_label_endpoints(store, monkeypatch):
    monkeypatch.setattr(routes, 'project_store', store)
    app = fastapi.FastAPI(); app.include_router(routes.router)
    with TestClient(app) as client:
        created = client.post(BASE + '/labels', json={'name': 'Antagonist'})
        assert created.status_code == 200, created.text
        assert created.json()['label_catalog'] == ['Antagonist']
        updated = client.put(BASE + '/states/a/labels', json={'labels': ['antagonist', 'ZMA']})
        assert updated.status_code == 200, updated.text
        assert updated.json()['states']['a']['labels'] == ['Antagonist', 'ZMA']
        assert client.get(BASE + '/labels').json()['states']['a'] == ['Antagonist', 'ZMA']
        assert client.put(BASE + '/states/a/labels', json={'labels': [' ']}).status_code == 400
        assert client.put(BASE + '/states/missing/labels', json={'labels': []}).status_code == 404
        assert client.get('/projects/p/systems/missing/labels').status_code == 404
        assert client.post(BASE + '/states', data={'name': 'bad', 'labels': 'not json'}).status_code in (400, 422)


def test_new_legacy_state_saves_manual_tags(store, monkeypatch):
    from phase.services.project_store import DescriptorState
    monkeypatch.setattr(routes, 'project_store', store)
    def register(_store, project, system, *, state_id, name, pdb_path, storage_key, **kwargs):
        system.states[state_id] = DescriptorState(state_id, name, pdb_file=str(pdb_path), storage_key=storage_key)
        store.save_system(system)
    monkeypatch.setattr(routes, 'register_state_from_pdb', register)
    app = fastapi.FastAPI(); app.include_router(routes.router)
    with TestClient(app) as client:
        response = client.post(BASE + '/states', data={'name': 'New PDB', 'labels': '["Antagonist", "ZMA"]'}, files={'pdb': ('new.pdb', b'PDB fixture')})
        assert response.status_code == 200, response.text
        state = next(s for s in response.json()['states'].values() if s['name'] == 'New PDB')
        assert state['labels'] == ['Antagonist', 'ZMA']
        assert response.json()['label_catalog'] == ['Antagonist', 'ZMA']


def test_delete_catalog_label_cascades_to_states(store, monkeypatch):
    from phase.services.state_labels import save_labels
    save_labels(store, 'p', 's', 'a', ['Agonist / full', 'NECA'])
    save_labels(store, 'p', 's', 'b', ['Agonist / full'])
    monkeypatch.setattr(routes, 'project_store', store)
    app = fastapi.FastAPI(); app.include_router(routes.router)
    with TestClient(app) as client:
        response = client.request('DELETE', BASE + '/labels', json={'name': 'Agonist / full'})
        assert response.status_code == 200, response.text
        assert response.json()['label_catalog'] == ['NECA']
        assert response.json()['states']['a']['labels'] == ['NECA']
        assert response.json()['states']['b']['labels'] == []
        assert client.request('DELETE', BASE + '/labels', json={'name': 'missing'}).status_code == 404
        assert client.request('DELETE', BASE + '/labels', json={'name': ' '}).status_code == 400
