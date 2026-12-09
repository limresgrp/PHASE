"""Inspect frozen common residue/interaction support without changing analyses."""
import json
import re
from pathlib import Path
import uuid

import numpy as np

KINDS = {'delta_energy', 'endpoint_frustration', 'model_pair_hotspots', 'experimental_structure_benchmark', 'comparative_structural_report'}


def read_support(directory):
    with np.load(Path(directory) / 'analysis.npz', allow_pickle=False) as data:
        if 'common_node_mask' not in data and 'common_support' not in data:
            raise ValueError('This older analysis has no frozen common support. Rerun it to inspect support safely.')
        if 'residue_keys' not in data:
            raise ValueError('This analysis has no saved residue basis. Rerun it to inspect support safely.')
        keys = data['residue_keys'].astype(str).tolist()
        edges = np.asarray(data['edge_index'] if 'edge_index' in data else data['edges'], int).reshape(-1, 2)
        if 'common_node_mask' in data:
            nodes = data['common_node_mask'].astype(bool)
            pairs = data['common_edge_mask'].astype(bool)
        elif 'common_support' in data:
            common = data['common_support'].astype(bool)
            nodes, pairs = common[:len(keys)], common[len(keys):]
        else:
            raise ValueError('This older analysis has no frozen common support. Rerun it to inspect support safely.')
    if nodes.shape != (len(keys),) or pairs.shape != (len(edges),):
        raise ValueError('Saved common support does not match the residue/edge basis; rerun this analysis.')
    if pairs.any():
        nodes = nodes.copy()
        nodes[np.unique(edges[pairs])] = True
    return keys, edges, nodes, pairs


def inspect_support(store, project, system_id, cluster, kind, identifier):
    if kind not in KINDS:
        raise ValueError('Unsupported analysis type.')
    identifier = str(uuid.UUID(identifier))
    entry = store.get_cluster_entry(project, system_id, cluster)
    root = store.resolve_path(project, system_id, entry['path'])
    root = root if root.is_dir() else root.parent
    directory = root / 'analyses' / kind / identifier
    keys, edges, nodes, pairs = read_support(directory)
    meta = json.loads((directory / 'analysis_metadata.json').read_text())
    from phase.common.residue_selections import selected_residue_indices_from_setup
    system = store.get_system(project, system_id)
    records = {r['residue_key']: r for r in getattr(system, 'reference_residue_records', [])}
    identity_path = directory / 'residue_identities.json'
    identities = json.loads(identity_path.read_text()) if identity_path.is_file() else {}
    substitutions = {}
    for sid, rows in identities.items():
        for row in rows:
            if row.get('mutated') is True:
                substitutions.setdefault(row['key'], []).append(dict(state_id=sid,
                    reference_name=row.get('reference_name'), actual_name=row.get('actual_name')))
    def residue(i):
        record = records.get(keys[i], {})
        match = re.fullmatch(r'res_(-?\d+)_([A-Za-z]+)', keys[i])
        name = f"{record.get('resname', '')}{record.get('resid', '')}" or (f'{match[2]}{match[1]}' if match else keys[i])
        return dict(index=int(i), key=keys[i], name=name, substitutions=substitutions.get(keys[i], []))
    selections = []
    for path in sorted((root / 'ui_setups').glob('*.json')):
        setup = json.loads(path.read_text())
        if setup.get('setup_type') != 'residue_selection':
            continue
        payload = setup.get('payload') or {}
        if not payload.get('blocks'):
            payload = {**payload, 'blocks': [{'residue_indices': payload.get('selected_residue_indices', [])}]}
        indices = sorted(selected_residue_indices_from_setup(payload, keys))
        excluded = [residue(i) for i in indices if not nodes[i]]
        selections.append(dict(setup_id=path.stem, name=setup.get('name') or path.stem,
            total=len(indices), covered=len(indices)-len(excluded), complete=bool(indices) and not excluded,
            excluded=excluded, outside_basis=not bool(indices)))
    return dict(support_mode=meta.get('support_mode', meta.get('parameters', {}).get('support_mode', 'common_support')),
        residue_count=int(nodes.sum()), total_residues=len(keys), edge_count=int(pairs.sum()), total_edges=len(edges),
        residues=[residue(i) for i in np.flatnonzero(nodes)], excluded=[residue(i) for i in np.flatnonzero(~nodes)],
        selections=selections, note='Common support means usable aligned categorical observations in every selected state/frame. It does not imply identical amino-acid identity or validate transferring an A2A Hamiltonian to Beta2AR.')
