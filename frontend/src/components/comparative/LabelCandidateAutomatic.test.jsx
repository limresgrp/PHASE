import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LabelCandidateAutomatic from './LabelCandidateAutomatic';
import { requestJSON } from '../../api/client';

jest.mock('../../api/client');
jest.mock('react-plotly.js', () => ({ data }) => <div data-testid="consensus-plot">{JSON.stringify(data)}</div>);
jest.mock('../visualization/HotspotStructure', () => (props) => <div data-testid="automatic-network">{JSON.stringify({ signed: props.signed, nodes: props.nodes, edges: props.edges, color: props.colorForValue?.(.8), legend: props.legend })}</div>);

const term = { term_id: 'node:res_2', feature_id: 'consensus:node:res_2', canonical_identity: 'THR2', term_type: 'node', keys: ['res_2'], residue_indices: [0], discrimination_score: .85, supporting_axes: 3, total_axes: 3, consensus_q: .003, qualified: true, status: 'supported across saved axes', mutation_states: [], axis_effects: [{ axis: 0, effect: .9 }, { axis: 1, effect: -.8 }, { axis: 2, effect: .85 }] };
const result = { terms: [term], total: 1, supported_count: 1, strong_count: 1, axes: [{ axis: 0, name: 'IF' }, { axis: 1, name: 'IT' }, { axis: 2, name: 'IP' }], residue_keys: ['res_2'], mutations: {}, identity_available: {}, single_axis: false };
const props = { report: { metadata: { analysis_id: 'run' }, states: [], selections: [] }, comparison: { comparison_id: 'comparison-0', target: 'ANTAGONIST', reference: 'INVERSE AGONIST' }, endpoint: '/analysis/run', clusterId: 'cluster', system: { reference_pdb_file: 'reference.pdb' } };

beforeEach(() => { requestJSON.mockReset(); });

test('automatically selects across axes and highlights unsigned strength, without fetching a single-axis network', async () => {
  requestJSON.mockResolvedValue(result);
  render(<LabelCandidateAutomatic {...props} />);
  expect(await screen.findByText('THR2')).toBeInTheDocument();
  expect(requestJSON).toHaveBeenCalledWith(expect.stringContaining('/automatic?cluster_id=cluster&comparison_id=comparison-0&min_effect=0.5&min_recurrence=1&max_q=0.05'));
  expect(screen.getByTestId('consensus-plot')).toHaveTextContent('0.8'); // Absolute effect of the negative IT axis.
  fireEvent.click(screen.getByRole('button', { name: 'Highlight in 3D' }));
  const network = JSON.parse((await screen.findByTestId('automatic-network')).textContent);
  expect(network.signed).toBe(false);
  expect(network.nodes[0].color).toBe(.85);
  expect(network.legend).toContain('not label preference');
  expect(requestJSON.mock.calls.some(([url]) => url.includes('/network?'))).toBe(false);
});

test('no supported discoveries are invented; exploration must be explicitly enabled', async () => {
  requestJSON.mockImplementation((url) => Promise.resolve(url.includes('exploratory=true') ? { ...result, supported_count: 0, terms: [{ ...term, qualified: false, status: 'strong but not fully supported' }] } : { ...result, supported_count: 0, terms: [], total: 0 }));
  render(<LabelCandidateAutomatic {...props} />);
  expect(await screen.findByText(/No candidates meet all criteria/)).toBeInTheDocument();
  expect(screen.queryByText('THR2')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: /Include strong exploratory candidates/ }));
  expect(await screen.findByText('strong but not fully supported')).toBeInTheDocument();
  expect(screen.getByText(/Exploratory overlay enabled/)).toBeInTheDocument();
});

test('thresholds trigger only a read of persisted results; single-axis runs are explicitly identified', async () => {
  requestJSON.mockResolvedValue({ ...result, axes: result.axes.slice(0, 1), single_axis: true });
  render(<LabelCandidateAutomatic {...props} />);
  await screen.findByText(/Only one saved axis is available/);
  fireEvent.change(screen.getByLabelText('Automatic minimum strength'), { target: { value: '.7' } });
  await waitFor(() => expect(requestJSON.mock.calls.some(([url]) => Number(new URLSearchParams(url.split('?')[1]).get('min_effect')) === .7)).toBe(true));
  expect(requestJSON.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
});
