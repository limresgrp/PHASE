import { fireEvent, render, screen } from '@testing-library/react';
import ComparativeReportSetup from './ComparativeReportSetup';
import ComparativeReportResults from './ComparativeReportResults';

jest.mock('../../api/client');

jest.mock('react-plotly.js', () => ({ data, layout }) => <div data-testid="plot" aria-label={layout.title.text}>{JSON.stringify(data)}</div>);

const context = { models: [{ model_id: 'a', name: 'Model A' }, { model_id: 'b', name: 'Model B' }],
  states: ['One', 'Two', 'Three'].map((name, i) => ({ state_id: `s${i}`, name, n_frames: 1, mapping_ready: true, coverage: .9, metadata: {} })),
  selections: [{ selection_id: 'region', name: 'Region', residue_indices: [0, 1] }] };

test('setup validates zero/one state and supports search, selection and deselection', () => {
  const submit = jest.fn();
  render(<ComparativeReportSetup context={context} onSubmit={submit} onClose={() => {}} />);
  const button = screen.getByRole('button', { name: 'Build report' });
  expect(button).toBeDisabled();
  fireEvent.click(screen.getByLabelText('State One'));
  fireEvent.click(screen.getByLabelText(/Region/));
  expect(button).toBeDisabled();
  fireEvent.click(screen.getByLabelText('State Two'));
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ state_ids: ['s0', 's1'], selection_ids: ['region'], axis: { model_a_id: 'a', model_b_id: 'b' }, support_mode: 'common_support', term_mode: 'both' }));
  fireEvent.click(screen.getByRole('button', { name: 'Clear states' }));
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Search states'), { target: { value: 'Three' } });
  expect(screen.queryByLabelText('State One')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Select all visible eligible states' }));
  expect(screen.getByLabelText('State Three')).toBeChecked();
});

function report(n = 3) {
  const states = Array.from({ length: n }, (_, i) => ({ state_id: `s${i}`, name: `State ${i}` }));
  const pairs = states.flatMap((a, i) => states.slice(i + 1).map((b, k) => ({ i, j: i + 1 + k, global_delta: 1,
    explanation: `Explanation ${a.name} to ${b.name}`, selections: [{ selection_id: 'r', name: 'Region', delta: 1, absolute_change: 1, share_absolute_selected_change: 1 }] })));
  return { metadata: { name: 'Report' }, states, pairs, selections: [{ selection_id: 'r', name: 'Region' }],
    global_scores: states.map((_, i) => i), global_ranks: states.map((_, i) => i / (n - 1)), global_delta: states.map((_, i) => states.map((s, j) => j - i)),
    common_nodes: 2, common_edges: 1, overlap: true, share_label: 'Share of absolute selected-set change', orientation: 'Positive toward B',
    edge_policy: 'Incident edges', warnings: [], coverage: [], selection_overlap: [], caveat: 'Not causal mechanisms or calibrated free energies.' };
}

test('renders matrices and selection heatmap and changes the selected pair explanation', () => {
  render(<ComparativeReportResults report={report()} />);
  expect(screen.getByLabelText('Global differences: column destination − row source')).toBeInTheDocument();
  expect(screen.getByLabelText('Selected-region changes (overlapping regions are not additive)')).toBeInTheDocument();
  expect(screen.getByText(/regions are not an exhaustive decomposition/)).toBeInTheDocument();
  expect(screen.getByText('Explanation State 0 to State 1')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Comparison'), { target: { value: '2' } });
  expect(screen.getByText('Explanation State 1 to State 2')).toBeInTheDocument();
});

test('large state sets use matrix and two state selectors instead of an enormous pair menu', () => {
  render(<ComparativeReportResults report={report(21)} />);
  expect(screen.queryByLabelText('Comparison')).not.toBeInTheDocument();
  expect(screen.getByLabelText('First state')).toBeInTheDocument();
  expect(screen.getByLabelText('Second state')).toBeInTheDocument();
  expect(screen.getByText('Pair heatmap page 1')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next pairs' }));
  expect(screen.getByText('Pair heatmap page 2')).toBeInTheDocument();
});

test('setup defaults to common support, previews the full state set, and submits raw/edge configuration', async () => {
  const { requestJSON } = require('../../api/client');
  requestJSON.mockResolvedValue({ common_nodes: 2, total_nodes: 3, common_edges: 1, total_edges: 2, exact: true, message: 'Assignment-based preview' });
  const submit = jest.fn();
  render(<ComparativeReportSetup context={context} previewEndpoint="/support-preview" clusterId="c" onSubmit={submit} onClose={() => {}} />);
  expect(screen.getByLabelText('Common support (recommended)')).toBeChecked();
  fireEvent.click(screen.getByLabelText('State One'));
  fireEvent.click(screen.getByLabelText('State Two'));
  fireEvent.click(screen.getByLabelText(/Region/));
  expect(await screen.findByText(/2 \/ 3 nodes; 1 \/ 2 edges; 3 total terms/)).toBeInTheDocument();
  expect(requestJSON).toHaveBeenCalledWith('/support-preview', expect.objectContaining({ body: expect.objectContaining({ state_ids: ['s0', 's1'], term_mode: 'both' }) }));
  fireEvent.click(screen.getByLabelText('Raw support'));
  fireEvent.change(screen.getByLabelText('Scored terms'), { target: { value: 'edges' } });
  fireEvent.click(screen.getByRole('button', { name: 'Build report' }));
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ support_mode: 'raw', term_mode: 'edges' }));
});
