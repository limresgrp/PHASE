"""Authoritative multi-label annotations, independent of long-running job saves."""
from contextlib import contextmanager
from pathlib import Path
import json

from phase.services.project_store import _write_json

FILENAME = 'state_labels.json'


def normalize_labels(values):
    if not isinstance(values, list) or len(values) > 64:
        raise ValueError('Supply at most 64 labels as a list.')
    result, seen = [], set()
    for value in values:
        if not isinstance(value, str) or not value.strip() or len(value.strip()) > 80:
            raise ValueError('Labels must be nonempty text of at most 80 characters.')
        label = ' '.join(value.split())
        if label.casefold() not in seen:
            result.append(label); seen.add(label.casefold())
    return result


def _read(directory):
    path = Path(directory) / FILENAME
    return json.loads(path.read_text()) if path.is_file() else dict(revision=0, labels=[], states={})


def apply_state_labels(system, directory):
    registry = _read(directory)
    for sid, state in system.states.items():
        entry = registry.get('states', {}).get(sid)
        created_at = state.get('created_at') if isinstance(state, dict) else state.created_at
        if entry and entry.get('created_at') == created_at:
            if isinstance(state, dict):
                state['labels'] = list(entry['labels'])
            else:
                state.labels = list(entry['labels'])
    labels = list(registry.get('labels', []))
    for state in system.states.values():
        labels.extend(state.get('labels', []) if isinstance(state, dict) else getattr(state, 'labels', []))
    # The catalog is system-scoped and reusable, including currently unused labels.
    unique = {}
    for label in labels:
        unique.setdefault(label.casefold(), label)
    system.label_catalog = sorted(unique.values(), key=str.casefold)
    return system


@contextmanager
def _lock(directory):
    import fcntl
    with (Path(directory) / '.state_labels.lock').open('a') as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(stream, fcntl.LOCK_UN)


def save_labels(store, project, system_id, state_id=None, labels=None, create_label=None):
    values = normalize_labels([] if labels is None else labels) if state_id is not None else normalize_labels([create_label])
    directory = store._system_dir(project, system_id)
    with _lock(directory):
        system = store.get_system(project, system_id)
        if state_id is not None and state_id not in system.states:
            raise FileNotFoundError(f'State {state_id!r} does not exist.')
        registry = _read(directory)
        catalog = {value.casefold(): value for value in getattr(system, 'label_catalog', [])}
        for value in values:
            catalog.setdefault(value.casefold(), value)
        canonical = [catalog[value.casefold()] for value in values]
        registry.update(labels=sorted(catalog.values(), key=str.casefold), revision=registry.get('revision', 0) + 1)
        if state_id is not None:
            registry.setdefault('states', {})[state_id] = dict(labels=canonical, created_at=system.states[state_id].created_at)
        _write_json(directory / FILENAME, registry)
        # The registry remains authoritative if another job later saves stale metadata.
        apply_state_labels(system, directory)
        store.save_system(system)
    return system


def delete_label(store, project, system_id, name):
    """Remove a catalog label and all assignments without editing saved analyses."""
    label = normalize_labels([name])[0].casefold()
    directory = store._system_dir(project, system_id)
    with _lock(directory):
        system = store.get_system(project, system_id)
        if not any(tag.casefold() == label for tag in system.label_catalog):
            raise FileNotFoundError(f'Label {name!r} does not exist.')
        registry = _read(directory)
        registry['labels'] = [tag for tag in system.label_catalog if tag.casefold() != label]
        registry['revision'] = registry.get('revision', 0) + 1
        for entry in registry.get('states', {}).values():
            entry['labels'] = [tag for tag in entry['labels'] if tag.casefold() != label]
        # Snapshot every state, including empty assignments, so a stale job cannot
        # restore the removed tag from an older state metadata object.
        for sid, state in system.states.items():
            state.labels = [tag for tag in state.labels if tag.casefold() != label]
            registry.setdefault('states', {})[sid] = dict(labels=state.labels, created_at=state.created_at)
        _write_json(directory / FILENAME, registry)
        apply_state_labels(system, directory)
        store.save_system(system)
    return system


def annotation_snapshot(system, state_ids):
    """Freeze descriptive tags without assigning mutually exclusive groups."""
    return dict(name='Independent structures (no label grouping)', kind='categorical',
                categories=['Selected structures'], labels={}, source='state_annotations',
                state_ids=list(state_ids),
                state_labels={sid: list(getattr(system.states[sid], 'labels', [])) for sid in state_ids})


def resolve_pair(system, pair, overlap_policy='error'):
    pair = normalize_labels(pair)
    if len(pair) != 2 or overlap_policy not in ('error', 'exclude'):
        raise ValueError('Choose two distinct state labels and error/exclude overlap handling.')
    catalog = {label.casefold(): label for label in getattr(system, 'label_catalog', [])}
    for state in system.states.values():
        catalog.update({label.casefold(): label for label in getattr(state, 'labels', [])})
    if any(label.casefold() not in catalog for label in pair):
        raise ValueError('Choose existing state labels; assign labels on the System page first.')
    a, b = [catalog[label.casefold()] for label in pair]
    selected, overlap = {}, []
    for sid, state in system.states.items():
        tags = {label.casefold() for label in getattr(state, 'labels', [])}
        in_a, in_b = a.casefold() in tags, b.casefold() in tags
        if in_a and in_b:
            overlap.append(sid)
        elif in_a or in_b:
            selected[sid] = a if in_a else b
    if overlap and overlap_policy == 'error':
        names = ', '.join(system.states[sid].name for sid in overlap)
        raise ValueError(f'States carry both {a!r} and {b!r}: {names}. Remove the ambiguity or explicitly exclude overlaps; states cannot enter both groups.')
    if any(label not in selected.values() for label in (a, b)):
        raise ValueError('Each selected label must have at least one non-overlapping state.')
    ids = sorted(selected, key=lambda sid: (system.states[sid].name.casefold(), sid))
    return dict(name=f'{a} vs {b}', kind='categorical', categories=[a, b], labels={sid: selected[sid] for sid in ids},
        state_ids=ids, state_labels={sid: list(getattr(system.states[sid], 'labels', [])) for sid in ids},
        excluded_overlap_ids=overlap, overlap_policy=overlap_policy, source='state_labels')


def restrict_label_cohort(snapshot, state_ids):
    """Explicit opt-in subset; normal tag comparisons still include every member."""
    if state_ids is None:
        return snapshot
    if not state_ids or len(set(state_ids)) != len(state_ids) or not set(state_ids) <= set(snapshot['state_ids']):
        raise ValueError('Choose a nonempty subset of states matching the selected labels.')
    if any(not any(snapshot['labels'][sid] == tag for sid in state_ids) for tag in snapshot['categories']):
        raise ValueError('The restricted cohort must retain at least one state per label.')
    return {**snapshot, 'matching_state_ids': snapshot.get('matching_state_ids', snapshot['state_ids']),
            'state_ids': list(state_ids), 'labels': {sid: snapshot['labels'][sid] for sid in state_ids},
            'state_labels': {sid: snapshot['state_labels'][sid] for sid in state_ids}}
