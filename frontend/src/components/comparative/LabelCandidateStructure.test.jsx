import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import LabelCandidateResults from './LabelCandidateResults';
import { requestJSON } from '../../api/client';

jest.mock('../../api/client');
jest.mock('react-plotly.js', () => () => null);
jest.mock('../visualization/HotspotStructure', () => (props) => <div><pre data-testid="network-props">{JSON.stringify({ nodes: props.nodes, edges: props.edges, markers: props.markers, data: props.data })}</pre><button onClick={() => props.onStructureChange('_reference')}>Display system reference</button><button onClick={() => props.onStructureChange('s1')}>Display PDB1</button></div>);

const node = { feature_id: 'n', canonical_identity: 'THR2', term_type: 'node', axis: 0, rank_biserial: .8, keys: ['res_2'], residue_indices: [0], bh_q: .2, mutation_states: ['s1'] };
const edge = { feature_id: 'e', canonical_identity: 'THR2–SER3', term_type: 'edge', axis: 0, rank_biserial: -.7, keys: ['res_2', 'res_3'], residue_indices: [0, 1], bh_q: .01 };
const report = { metadata: { name: 'Discovery', analysis_id: 'id' }, states: [{ state_id: 's0', name: 'PDB0' }, { state_id: 's1', name: 'PDB1' }], axes: [{ axis: 0, name: 'INzma − Theo' }], n_features: 300, warnings: [], selections: [], modules: [], ablation: [], comparisons: [{ comparison_id: 'c0', target: 'Antagonist', reference: 'Inverse agonist', stability: [] }, { comparison_id: 'c1', target: 'Agonist', reference: 'Antagonist', stability: [] }] };
const system = { states: { s0: { state_id: 's0', name: 'PDB0', pdb_file: 'a.pdb' }, s1: { state_id: 's1', name: 'PDB1', pdb_file: 'b.pdb' } } };
const network = { residue_keys: ['res_2', 'res_3', 'res_4'], terms: [node, edge], total: 2, identity_available: { s0: true, s1: true }, mutations: {
  s0: [{ key: 'res_3', reference_name: 'SER', actual_name: 'ALA', target_identity: 'A:88' }, { key: 'res_4', reference_name: 'GLY', actual_name: 'ASP', target_identity: 'A:89' }],
  s1: [{ key: 'res_2', reference_name: 'THR', actual_name: 'VAL', target_identity: 'B:5' }],
} };
const props = () => JSON.parse(screen.getByTestId('network-props').textContent);
beforeEach(() => {
  requestJSON.mockReset();
  requestJSON.mockImplementation((url) => Promise.resolve(url.includes('/network?') ? network : { terms: [node], total: 300 }));
});
const open = async () => {
  render(<LabelCandidateResults report={report} system={system} endpoint="/analysis/id" clusterId="cluster" />);
  await screen.findByRole('button', { name: 'THR2' });
  fireEvent.click(screen.getByRole('button', { name: '3D' }));
  await screen.findByTestId('network-props');
};

test('opens the entire filtered comparison without clicking a candidate; table pagination is not a 3D limit', async () => {
  await open();
  expect(props().nodes).toHaveLength(1);
  expect(props().edges).toHaveLength(1); // Not in the one-row table response.
  expect(props().data.residue_keys).toEqual(network.residue_keys);
  const url = requestJSON.mock.calls.find(([path]) => path.includes('/network?'))[0];
  expect(url).not.toContain('offset='); expect(url).not.toContain('limit=');
  expect(requestJSON.mock.calls.some(([path]) => path.includes('/term?'))).toBe(false);
  fireEvent.change(screen.getByLabelText('Candidate label comparison'), { target: { value: 'c1' } });
  await waitFor(() => expect(requestJSON).toHaveBeenCalledWith(expect.stringContaining('/network?cluster_id=cluster&comparison_id=c1')));
});

test('orange includes relevant edge endpoints only, with actual PDB substitutions and explicit context-only mode', async () => {
  await open();
  fireEvent.click(screen.getByText('Mutations in the displayed PDB'));
  expect(props().markers.map((row) => row.key)).toEqual(['res_3']);
  expect(props().markers[0].mutationLabel).toBe('SER → ALA (A:88)');
  expect(screen.getByRole('heading', { name: 'Which mutations are in PDB0?' })).toBeInTheDocument();
  expect(screen.getAllByText('SER → ALA (A:88)')[0]).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Orange mutation markers'), { target: { value: 'all' } });
  expect(props().markers.map((row) => row.key)).toEqual(['res_3', 'res_4']);
  expect(props().markers.find((row) => row.key === 'res_4').isCandidate).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Display PDB1' }));
  expect(props().markers.map((row) => row.key)).toEqual(['res_2']);
  fireEvent.change(screen.getByLabelText('Orange mutation markers'), { target: { value: 'none' } });
  expect(props().markers).toEqual([]);
  expect(props().nodes[0].color).toBe(.8);
  fireEvent.click(screen.getByRole('button', { name: 'Display system reference' }));
  expect(screen.getByText('This is the system reference itself; it has no sequence mismatch relative to itself.')).toBeInTheDocument();
});

test('candidate filters also filter the whole network, while all-axes mode avoids ambiguous coloring', async () => {
  await open();
  fireEvent.change(screen.getByLabelText('Maximum candidate q'), { target: { value: '.05' } });
  await waitFor(() => expect(requestJSON.mock.calls.some(([url]) => url.includes('/network?') && Number(new URLSearchParams(url.split('?')[1]).get('max_q')) === .05)).toBe(true));
  fireEvent.change(screen.getByLabelText('Candidate axis'), { target: { value: '' } });
  await act(async () => { await Promise.resolve(); });
  expect(screen.queryByTestId('network-props')).not.toBeInTheDocument();
  expect(screen.getByText('Choose one PHASE axis for the 3D network; different axes are not silently averaged.')).toBeInTheDocument();
});
