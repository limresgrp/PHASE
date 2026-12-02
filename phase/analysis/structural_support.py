"""Frozen observation support for static-structure score decompositions."""
from dataclasses import dataclass
import hashlib
import json

import numpy as np


def support_hash(node_mask, edge_mask):
    payload = {'node_mask': np.asarray(node_mask, bool).tolist(),
               'edge_mask': np.asarray(edge_mask, bool).tolist()}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


@dataclass
class SupportMask:
    mode: str
    node_mask: np.ndarray
    edge_mask: np.ndarray
    node_observed: np.ndarray
    edge_observed: np.ndarray
    common_nodes: np.ndarray
    common_edges: np.ndarray

    @property
    def term_mask(self):
        return np.concatenate([self.node_mask, self.edge_mask], axis=1)

    @property
    def per_state_observed_counts(self):
        return {'nodes': self.node_observed.sum(axis=1), 'edges': self.edge_observed.sum(axis=1)}

    @property
    def common_counts(self):
        return {'nodes': int(self.common_nodes.sum()), 'edges': int(self.common_edges.sum())}

    def metadata(self, state_ids):
        return dict(support_mode=self.mode,
                    support_scope='all_selected_states' if self.mode == 'common_support' else 'per_state_observed_terms',
                    support_state_ids=list(state_ids),
                    common_node_count=int(self.common_nodes.sum()), common_edge_count=int(self.common_edges.sum()),
                    common_term_count=int(self.common_nodes.sum() + self.common_edges.sum()),
                    support_hash=support_hash(self.node_mask, self.edge_mask))


def compute_support_mask(state_decompositions, edges, n_nodes, mode='common_support', *,
                         node_observed=None, edge_observed=None):
    """Return per-state scoring masks; missing edge endpoints always invalidate edges.

    Accept one (states, terms) decomposition or (axes, states, terms). In the
    latter case structural support is shared by all axes; absent couplings must
    already be represented by mathematical zeros, not missing observations.
    """
    if mode not in ('common_support', 'raw'):
        raise ValueError('Choose common_support or raw support.')
    terms = np.asarray(state_decompositions, dtype=float)
    edges = np.asarray(edges, int).reshape(-1, 2)
    if terms.ndim not in (2, 3) or terms.shape[-1] != n_nodes + len(edges) or np.isinf(terms).any():
        raise ValueError('Invalid structural decomposition dimensions or values.')
    if len(edges) and (edges.min() < 0 or edges.max() >= n_nodes):
        raise ValueError('Edge endpoint outside canonical basis.')
    finite = np.isfinite(terms)
    if terms.ndim == 3:
        finite = finite.all(axis=0)
    nodes, interactions = finite[:, :n_nodes].copy(), finite[:, n_nodes:].copy()
    if node_observed is not None:
        nodes &= np.asarray(node_observed, bool)
    interactions &= nodes[:, edges].all(axis=2)
    if edge_observed is not None:
        interactions &= np.asarray(edge_observed, bool)
    common_nodes, common_edges = nodes.all(axis=0), interactions.all(axis=0)
    if mode == 'common_support':
        node_mask = np.broadcast_to(common_nodes, nodes.shape).copy()
        edge_mask = np.broadcast_to(common_edges, interactions.shape).copy()
    else:
        node_mask, edge_mask = nodes.copy(), interactions.copy()
    return SupportMask(mode, node_mask, edge_mask, nodes, interactions, common_nodes, common_edges)


def aggregate_supported(terms, mask):
    """Aggregate observed terms without inventing a zero for an empty support."""
    terms = np.asarray(terms, float)
    mask = np.broadcast_to(np.asarray(mask, bool), terms.shape) & np.isfinite(terms)
    result = np.where(mask, terms, 0.).sum(axis=-1)
    return np.where(mask.any(axis=-1), result, np.nan)
