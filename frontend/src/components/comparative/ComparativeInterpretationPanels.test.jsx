import { fireEvent, render, screen } from '@testing-library/react';
import { ContributionBalance, LocalSimilarity, IdentityQC } from './ComparativeInterpretationPanels';
import { orientPair, mappedIdentity } from './comparativeDisplay';

jest.mock('react-plotly.js', () => ({ data }) => <div data-testid="interpretation-plot">{JSON.stringify(data)}</div>);
const stats = { net: 2, positive: 5, negative: -3, absolute: 8, cancellation: .75, supported: 4, changed: 3, unchanged: 1 };
const report = { states: [{ state_id: 'a', name: 'First PDB' }, { state_id: 'b', name: 'Second PDB' }],
  pairs: [{ i: 0, j: 1, state_a_id: 'a', state_b_id: 'b', global_delta: 2, selections: [], balance: { total: stats, nodes: stats, edges: { ...stats, net: 0 }, regions: [] } }],
  local_similarity: { term_count: 12, distances: [[0, .2], [.2, 0]] }, support_mode: 'common_support',
  identity_qc: { mutated_keys: ['res_84'], excluded_nodes: 1, excluded_edges: 3, removed_common_nodes: 1, removed_common_edges: 2, states: [{ state_id: 'a', mutations: 1, unknown: 0 }], provenance: 'frozen snapshot' } };

test('balance reverses signed components, not absolute changes, when the pair is swapped', () => {
  const pair = orientPair(report, 1, 0);
  expect(pair.balance.total).toMatchObject({ net: -2, positive: 3, negative: -5, absolute: 8, cancellation: .75 });
  render(<ContributionBalance report={report} pair={pair} />);
  expect(screen.getByText('75.0%')).toBeInTheDocument();
  expect(JSON.parse(screen.getByTestId('interpretation-plot').textContent)[0].y).toEqual([-2, 0, -2]);
});

test('similarity is lazy and labels explain the fixed support and metric', () => {
  render(<LocalSimilarity report={report} onPair={jest.fn()} />);
  expect(screen.queryByTestId('interpretation-plot')).not.toBeInTheDocument();
  expect(screen.getByText(/12 common terms across all 2/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show local similarity matrix' }));
  expect(JSON.parse(screen.getByTestId('interpretation-plot').textContent)[0].z).toEqual([[0, .2], [.2, 0]]);
});

test('mutation exclusions and actual mapped identities are explicit, unknown is not matched', () => {
  render(<IdentityQC report={{ ...report, mutation_policy: 'exclude' }} />);
  expect(screen.getByText(/1 nodes and 2 edges were in the original common support/)).toBeInTheDocument();
  expect(mappedIdentity({ actual_name: 'ALA', target_identity: 'A:88', mutated: true })).toBe('ALA A:88 · MUTATION');
  expect(mappedIdentity(null)).toContain('Unknown');
});

test('raw waterfall accounts for unmatched coverage rather than implying false additivity', () => {
  render(<ContributionBalance report={{ ...report, support_mode: 'raw' }} pair={{ ...report.pairs[0], global_delta: 7 }} />);
  const plot = JSON.parse(screen.getByTestId('interpretation-plot').textContent)[0];
  expect(plot.x).toContain('Coverage residual');
  expect(plot.y).toEqual([2, 0, 5, 7]);
});
