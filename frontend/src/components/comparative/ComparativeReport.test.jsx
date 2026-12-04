import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  return { metadata: { name: 'Report', model_a_id: 'a', model_b_id: 'b', models: [{ model_id: 'a', name: 'INzma' }, { model_id: 'b', name: 'FANG' }] }, states, pairs, selections: [{ selection_id: 'r', name: 'Region' }],
    global_scores: states.map((_, i) => i), global_ranks: states.map((_, i) => i / (n - 1)), global_delta: states.map((_, i) => states.map((s, j) => j - i)),
    common_nodes: 2, common_edges: 1, overlap: true, share_label: 'Share of absolute selected-set change', orientation: 'Positive toward B',
    edge_policy: 'Incident edges', warnings: [], coverage: [], selection_overlap: [], caveat: 'Not causal mechanisms or calibrated free energies.' };
}

test('renders matrices and selection heatmap and changes the selected pair explanation', () => {
  render(<ComparativeReportResults report={report()} />);
  expect(screen.getByLabelText('Pairwise score change — column minus row')).toBeInTheDocument();
  expect(screen.queryByLabelText('Regional changes across ordered pairs')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Compare regional changes across all structure pairs' }));
  expect(screen.getByLabelText('Regional changes across ordered pairs')).toBeInTheDocument();
  expect(screen.getByText(/Regions share residues or interactions/)).toBeInTheDocument();
  expect(screen.getAllByText('The whole-protein comparison contributes +1 toward making State 1 more like FANG, relative to State 0.').length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText('Second structure (compare)'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('First structure (subtract)'), { target: { value: '1' } });
  expect(screen.getAllByText('The whole-protein comparison contributes +1 toward making State 2 more like FANG, relative to State 1.').length).toBeGreaterThan(0);
});

test('large state sets use matrix and two state selectors instead of an enormous pair menu', () => {
  render(<ComparativeReportResults report={report(21)} />);
  expect(screen.queryByLabelText('Comparison')).not.toBeInTheDocument();
  expect(screen.getByLabelText('First structure (subtract)')).toBeInTheDocument();
  expect(screen.getByLabelText('Second structure (compare)')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Compare regional changes across all structure pairs' }));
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


test('choosing a first structure after the second in storage order does not swap dropdowns', () => {
  render(<ComparativeReportResults report={report()} />);
  fireEvent.change(screen.getByLabelText('First structure (subtract)'), { target: { value: '2' } });
  expect(screen.getByLabelText('First structure (subtract)')).toHaveValue('2');
  expect(screen.getByLabelText('Second structure (compare)')).toHaveValue('1');
  expect(screen.getByText('Change = score(State 1) − score(State 2) = -1.00000')).toBeInTheDocument();
  expect(screen.getAllByText('The whole-protein comparison contributes -1 toward making State 1 more like INzma, relative to State 2.').length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('button', { name: 'Swap structures' }));
  expect(screen.getByLabelText('First structure (subtract)')).toHaveValue('1');
  expect(screen.getByLabelText('Second structure (compare)')).toHaveValue('2');
  expect(screen.getByText('Change = score(State 2) − score(State 1) = 1.00000')).toBeInTheDocument();
});

test('QC explains observed counts versus common counts and labels overlap by region name', () => {
  const data = report();
  data.coverage = [{ state_id: 's0', selection_id: 'r', observed_nodes: 3, total_nodes: 5, observed_edges: 1, total_edges: 2, common_nodes: 2, common_edges: 1, poor_support: true }];
  data.selection_overlap = [{ selection_a: 'r', selection_b: 'r', shared_nodes: 1, shared_edges: 2 }];
  render(<ComparativeReportResults report={data} />);
  expect(screen.getByText('3/5 (60%)')).toBeInTheDocument();
  expect(screen.getByText('Low coverage (<80%)')).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Common residues' })).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Shared interactions' })).toBeInTheDocument();
});


test('region interpretations name both selected structures and endpoint models, and update on swap', () => {
  const data = report(2);
  data.states[0].name = '8GNG'; data.states[1].name = '3VG9';
  data.selections[0].name = 'NPxxY'; data.pairs[0].selections[0].name = 'NPxxY';
  render(<ComparativeReportResults report={data} />);
  expect(screen.getByText('NPxxY contributes +1 toward making 3VG9 more like FANG, relative to 8GNG.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Swap structures' }));
  expect(screen.getByText('NPxxY contributes -1 toward making 8GNG more like INzma, relative to 3VG9.')).toBeInTheDocument();
  expect(screen.queryByText('NPxxY contributes +1 toward making 3VG9 more like FANG, relative to 8GNG.')).not.toBeInTheDocument();
});

test('new-report scoring explanation follows the chosen endpoint model names', () => {
  render(<ComparativeReportSetup context={{ ...context, models: [{ model_id: 'a', name: 'INzma' }, { model_id: 'b', name: 'FANG' }, { model_id: 'c', name: 'Theo' }] }} onSubmit={() => {}} onClose={() => {}} />);
  expect(screen.getByText(/Score = E\(INzma\) − E\(FANG\)/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Model A'), { target: { value: 'c' } });
  expect(screen.getByText(/Score = E\(Theo\) − E\(FANG\)/)).toBeInTheDocument();
});


test('complete report download uses an API action rather than a page-navigation link', async () => {
  const { requestJSON, downloadArchive } = require('../../api/client');
  requestJSON.mockResolvedValue({ nodes: [], interactions: [], selection_delta: 0, node_delta: 0, edge_delta: 0 });
  downloadArchive.mockResolvedValue(undefined);
  const data = report(); data.metadata.analysis_id = 'report-id';
  render(<ComparativeReportResults report={data} endpoint="/reports/report-id" clusterId="c" />);
  await screen.findByText(/Full region change:/);
  expect(screen.queryByRole('link', { name: 'Download complete report (ZIP)' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Download complete report (ZIP)' }));
  await waitFor(() => expect(downloadArchive).toHaveBeenCalledWith('/reports/report-id/download?cluster_id=c', 'comparative-report-report-id.zip'));
});
