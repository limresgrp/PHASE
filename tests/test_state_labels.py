from copy import deepcopy
from types import SimpleNamespace

import pytest

from phase.services.project_store import ProjectStore, DescriptorState
from phase.services.state_labels import normalize_labels, save_labels, resolve_pair


@pytest.fixture
def store(tmp_path):
    store = ProjectStore(tmp_path / 'projects')
    store.create_project('Project', project_id='p')
    system = store.create_system('p', name='System', system_id='s')
    system.states = {sid: DescriptorState(sid, sid, storage_key=sid) for sid in ['a', 'b', 'c']}
    store.save_system(system)
    return store


def test_labels_roundtrip_and_stale_job_save_cannot_erase_edits(store):
    stale = deepcopy(store.get_system('p', 's'))
    save_labels(store, 'p', 's', 'a', [' Antagonist ', 'ZMA', 'antagonist'])
    save_labels(store, 'p', 's', 'b', ['ANTAGONIST'])
    store.save_system(stale)
    system = store.get_system('p', 's')
    assert system.states['a'].labels == ['Antagonist', 'ZMA']
    assert system.states['b'].labels == ['Antagonist']
    stale = deepcopy(system)
    save_labels(store, 'p', 's', 'a', [])
    store.save_system(stale)
    assert store.get_system('p', 's').states['a'].labels == []
    assert store.get_system('p', 's').label_catalog == ['Antagonist', 'ZMA']


def test_reused_state_id_does_not_inherit_labels(store):
    save_labels(store, 'p', 's', 'a', ['old'])
    system = store.get_system('p', 's')
    system.states['a'] = DescriptorState('a', 'replacement', storage_key='a', created_at='new')
    store.save_system(system)
    assert store.get_system('p', 's').states['a'].labels == []


def test_catalog_and_validation(store):
    save_labels(store, 'p', 's', create_label='Inverse agonist')
    assert store.get_system('p', 's').label_catalog == ['Inverse agonist']
    assert normalize_labels([' Inverse   agonist ', 'inverse agonist']) == ['Inverse agonist']
    for bad in ['A', [None], [' '], ['x' * 81], ['x'] * 65]:
        with pytest.raises(ValueError):
            normalize_labels(bad)
    with pytest.raises(FileNotFoundError):
        save_labels(store, 'p', 's', 'missing', ['x'])


def test_pair_includes_all_matching_states_and_explicitly_handles_overlap(store):
    save_labels(store, 'p', 's', 'a', ['Antagonist', 'ZMA'])
    save_labels(store, 'p', 's', 'b', ['Agonist', 'NECA'])
    save_labels(store, 'p', 's', 'c', ['Antagonist'])
    snapshot = resolve_pair(store.get_system('p', 's'), ['antagonist', 'agonist'])
    assert snapshot['state_ids'] == ['a', 'b', 'c']
    assert snapshot['labels'] == {'a': 'Antagonist', 'b': 'Agonist', 'c': 'Antagonist'}
    assert snapshot['state_labels']['a'] == ['Antagonist', 'ZMA']
    save_labels(store, 'p', 's', 'c', ['Antagonist', 'Agonist'])
    with pytest.raises(ValueError, match='both'):
        resolve_pair(store.get_system('p', 's'), ['Antagonist', 'Agonist'])
    excluded = resolve_pair(store.get_system('p', 's'), ['Antagonist', 'Agonist'], 'exclude')
    assert excluded['excluded_overlap_ids'] == ['c']
    assert excluded['state_ids'] == ['a', 'b']
    assert snapshot['state_ids'] == ['a', 'b', 'c']  # Frozen prior submission.


def test_clone_preserves_independent_labels_and_catalog(store):
    save_labels(store, 'p', 's', 'a', ['Antagonist', 'ZMA'])
    save_labels(store, 'p', 's', create_label='unused')
    clone = store.clone_system('p', 's', name='Clone', system_id='copy')
    assert clone.states['a'].labels == ['Antagonist', 'ZMA']
    assert clone.label_catalog == ['Antagonist', 'unused', 'ZMA']
    save_labels(store, 'p', 'copy', 'a', ['Agonist'])
    assert store.get_system('p', 's').states['a'].labels == ['Antagonist', 'ZMA']


def test_empty_group_is_rejected(store):
    save_labels(store, 'p', 's', 'a', ['A'])
    save_labels(store, 'p', 's', create_label='B')
    with pytest.raises(ValueError, match='Each selected label'):
        resolve_pair(store.get_system('p', 's'), ['A', 'B'])


def test_console_cli_replaces_then_clears_labels(store):
    from phase.scripts.offline_system import main
    root = str(store.base_dir.parent)
    args = ['--root', root, 'set-labels', '--project-id', 'p', '--system-id', 's', '--state-id', 'a']
    assert main(args + ['--label', 'Antagonist', '--label', 'ZMA']) == 0
    assert store.get_system('p', 's').states['a'].labels == ['Antagonist', 'ZMA']
    assert main(args) == 0
    assert store.get_system('p', 's').states['a'].labels == []


def test_candidate_console_uses_all_tagged_members_without_manual_per_state_labels(monkeypatch):
    from phase.scripts.label_candidates import interactive_config
    states = [dict(state_id=f's{i}', name=f'S{i}', labels=['A' if i < 3 else 'B', 'ligand']) for i in range(6)]
    context = dict(states=states, label_catalog=['A', 'B', 'ligand'], sources=[dict(name='Axis', analysis_id='id', analysis_type='experimental_structure_benchmark', axis_index=0, state_ids=[s['state_id'] for s in states])])
    responses = iter(['1', '1', '2', 'n', 'n', '', '', '', '', ''])
    monkeypatch.setattr('builtins.input', lambda prompt: next(responses))
    config = interactive_config(context)
    assert config['state_label_pair'] == ['A', 'B']
    assert config['state_label_snapshot']['state_ids'] == [f's{i}' for i in range(6)]
    assert 'labels' not in config and 'scheme_id' not in config


def test_delete_label_removes_all_assignments_and_survives_stale_saves(store):
    from phase.services.state_labels import delete_label
    save_labels(store, 'p', 's', 'a', ['Antagonist', 'ZMA'])
    save_labels(store, 'p', 's', 'b', ['Antagonist'])
    stale = deepcopy(store.get_system('p', 's'))
    snapshot = deepcopy(stale.states['a'].labels)
    result = delete_label(store, 'p', 's', 'ANTAGONIST')
    assert result.label_catalog == ['ZMA']
    assert result.states['a'].labels == ['ZMA']
    assert result.states['b'].labels == []
    assert result.states['c'].labels == []
    store.save_system(stale)
    reloaded = store.get_system('p', 's')
    assert reloaded.label_catalog == ['ZMA']
    assert reloaded.states['a'].labels == ['ZMA']
    assert reloaded.states['b'].labels == []
    assert snapshot == ['Antagonist', 'ZMA']
    with pytest.raises(FileNotFoundError):
        delete_label(store, 'p', 's', 'Antagonist')
    delete_label(store, 'p', 's', 'ZMA')
    assert store.get_system('p', 's').label_catalog == []


def test_delete_unused_label_and_allow_explicit_recreation(store):
    from phase.services.state_labels import delete_label
    save_labels(store, 'p', 's', create_label='Unused')
    delete_label(store, 'p', 's', 'Unused')
    assert store.get_system('p', 's').label_catalog == []
    save_labels(store, 'p', 's', create_label='Unused')
    assert store.get_system('p', 's').label_catalog == ['Unused']
