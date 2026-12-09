import json
from types import SimpleNamespace
import uuid

import numpy as np
import pytest
from phase.analysis.support_inspection import inspect_support
from phase.potts.masking import common_sample_support


def test_support_popup_lists_common_residues_and_saved_selection_exclusions(tmp_path):
    identifier = str(uuid.uuid4())
    directory = tmp_path / 'analyses/delta_energy' / identifier
    directory.mkdir(parents=True)
    np.savez(directory / 'analysis.npz', residue_keys=['res_2_SER', 'res_3_ALA', 'res_4_TYR'],
        edge_index=[[0, 1], [1, 2]], common_node_mask=[True, True, False], common_edge_mask=[True, False])
    (directory / 'analysis_metadata.json').write_text(json.dumps(dict(support_mode='common_support')))
    (tmp_path / 'ui_setups').mkdir()
    for name, indices in [('PIF', [0, 1]), ('Extracellular', [1, 2])]:
        (tmp_path / f'ui_setups/{name}.json').write_text(json.dumps(dict(name=name, setup_type='residue_selection', payload=dict(blocks=[dict(residue_indices=indices)]))))
    store = SimpleNamespace(get_cluster_entry=lambda *a: dict(path='cluster.npz'), resolve_path=lambda *a: tmp_path / a[-1], get_system=lambda *a: SimpleNamespace(reference_residue_records=[]))
    result = inspect_support(store, 'p', 's', 'c', 'delta_energy', identifier)
    assert result['residue_count'] == 2 and result['edge_count'] == 1
    assert result['residues'][0]['name'] == 'SER2'
    selections = {s['name']: s for s in result['selections']}
    assert selections['PIF']['complete']
    assert selections['Extracellular']['covered'] == 1
    assert selections['Extracellular']['excluded'][0]['key'] == 'res_4_TYR'
    assert 'identical amino-acid' in result['note']
    with pytest.raises(ValueError):
        inspect_support(store, 'p', 's', 'c', 'delta_energy', '../outside')


def test_common_support_uses_all_frames_not_a_random_subset_and_allows_empty_raw():
    values = {'a': np.array([[0, 1], [0, -2]]), 'b': np.array([[1, 1]])}
    assert common_sample_support(['a', 'b'], values.get, 2).tolist() == [True, False]
    values['c'] = np.array([[-2, 0]])
    with pytest.raises(ValueError, match='no common'):
        common_sample_support(['a', 'c'], values.get, 2)
    assert common_sample_support(['a', 'c'], values.get, 2, require_nonempty=False).tolist() == [False, False]


def test_support_inspection_http_route_reads_only_the_requested_analysis(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from backend.api.v1.routes import clusters
    identifier = str(uuid.uuid4())
    directory = tmp_path / 'analyses/delta_energy' / identifier
    directory.mkdir(parents=True)
    np.savez(directory / 'analysis.npz', residue_keys=['res_2_SER'], edge_index=np.empty((0, 2), int), common_node_mask=[True], common_edge_mask=[])
    (directory / 'analysis_metadata.json').write_text('{}')
    store = SimpleNamespace(get_cluster_entry=lambda *a: dict(path='cluster.npz'), resolve_path=lambda *a: tmp_path / a[-1], get_system=lambda *a: SimpleNamespace(reference_residue_records=[]))
    monkeypatch.setattr(clusters, 'project_store', store)
    app = FastAPI(); app.include_router(clusters.router)
    with TestClient(app) as client:
        response = client.get(f'/projects/p/systems/s/metastable/clusters/c/analyses/delta_energy/{identifier}/support')
        assert response.status_code == 200, response.text
        assert response.json()['residue_count'] == 1
