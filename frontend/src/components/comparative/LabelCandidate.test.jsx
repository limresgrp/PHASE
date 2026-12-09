import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import LabelCandidateSetup from './LabelCandidateSetup';
import LabelCandidateResults from './LabelCandidateResults';
import { requestJSON } from '../../api/client';

jest.mock('../../api/client');
jest.mock('react-plotly.js', () => ({ data, layout }) => <div data-testid="candidate-plot" aria-label={layout.title.text}>{JSON.stringify(data)}</div>);
jest.mock('../visualization/HotspotStructure', () => (props) => <div data-testid="candidate-structure">{props.legend}</div>);
const states = Array.from({ length: 6 }, (_, i) => ({ state_id: `s${i}`, name: `PDB${i}`, labels: [i < 3 ? 'A' : 'B', 'Ligand'] }));
const context = { sources: [{ analysis_type: 'comparative_structural_report', analysis_id: 'source', axis_index: 0, name: 'Saved axis', state_ids: states.map((s) => s.state_id) }], states, label_catalog: ['A', 'B', 'Ligand'],
  label_schemes: [{ scheme_id: 'labels', revision: 1, name: 'Pharmacology', categories: ['A', 'B'], labels: Object.fromEntries(states.map((s, i) => [s.state_id, i < 3 ? 'A' : 'B'])) }] };
const term = { feature_id: 'axis0:node:res_2', canonical_identity: 'THR_2', term_id: 'node:res_2', term_type: 'node', axis: 0,
  rank_biserial: 1, mean_difference: 3, hedges_g: 2, bh_q: .2, module_id: 'axis0-module1', observed_fraction: 1, support_count: 6, tested_axes: 1,
  axis_consistency: 1, loo_recurrence: 1, residue_indices: [0], keys: ['res_2'], mutation_states: ['s0'] };
const report = { metadata: { name: 'Discovery', analysis_id: 'id' }, states, axes: [{ axis: 0, name: 'INzma − Theo' }], n_features: 100,
  support_scope: 'All source structures', disclaimer: 'Association is not causality.', testing_family: 'Separate families', ranking: 'RBC', warnings: [], selections: [], modules: [], ablation: [],
  comparisons: [{ comparison_id: 'comparison-0', target: 'A', reference: 'B', n_target: 3, n_reference: 3, permutation_method: 'exact', permutations: 20, possible_assignments: 20,
    stability: [{ axis: 0, completed: 0, status: 'disabled: fewer than 5 structures per label', predictive_validation: { status: 'disabled: too few independent groups' } }] }],
  candidate_set_jaccard: [[1]], module_method: 'Correlation' };

beforeEach(() => { requestJSON.mockReset(); });

test('setup uses persisted axes and saved labels, reports counts, and submits no model fitting', async () => {
  requestJSON.mockResolvedValue({ n_features: 100, nodes: 30, edges: 70, complete_features: 100 });
  const submit = jest.fn();
  render(<LabelCandidateSetup context={context} endpoint="/label-candidates" schemeEndpoint="/schemes" clusterId="c" onSubmit={submit} onClose={() => {}} />);
  const button = screen.getByRole('button', { name: 'Run discovery' });
  expect(button).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: /Saved axis/ }));
  fireEvent.change(screen.getByLabelText('Label A'), { target: { value: 'A' } });
  fireEvent.change(screen.getByLabelText('Label B'), { target: { value: 'B' } });
  await waitFor(() => expect(button).toBeEnabled());
  expect(screen.getByText(/6 structures · labels: A: 3.*B: 3/)).toBeInTheDocument();
  fireEvent.click(button);
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ state_label_pair: ['A', 'B'], overlap_policy: 'error', support_mode: 'common_support', permutations: 5000, stability_repeats: 200 }));
  expect(submit.mock.calls[0][0]).not.toHaveProperty('model_fit');
});

test('ranking is paged and mutation filtering only reloads results; details retain actual identities', async () => {
  requestJSON.mockImplementation((url) => Promise.resolve(url.includes('/network?') ? { terms: [term], total: 1, residue_keys: ['res_2'], mutations: {}, identity_available: {} } : url.includes('/term?') ? { term, residue_keys: ['res_2'], axis_effects: [{ axis: 0, rank_biserial: 1 }], values: [{ state_id: 's0', name: 'PDB0', label: 'A', value: 2, identities: [{ actual_name: 'ALA', target_identity: 'A:88', mutated: true }] }] } : { terms: [term], total: 100, offset: 0, limit: 50 }));
  render(<LabelCandidateResults report={report} endpoint="/analyses/id" clusterId="c" projectId="p" systemId="s" system={{ states: { s0: { labels: ['A', 'Ligand'] } } }} />);
  await screen.findByRole('button', { name: 'THR_2' });
  fireEvent.click(screen.getByRole('checkbox', { name: /Hide terms touching sequence mismatches/ }));
  await waitFor(() => expect(requestJSON).toHaveBeenCalledWith(expect.stringContaining('exclude_mutations=true')));
  fireEvent.click(await screen.findByRole('button', { name: 'THR_2' }));
  await screen.findByText(/ALA A:88/);
  expect(screen.getAllByTestId('candidate-plot').some((plot) => plot.textContent.includes('All state labels: A, Ligand'))).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '3D' }));
  expect(await screen.findByTestId('candidate-structure')).toHaveTextContent('Association does not establish causality');
  expect(requestJSON.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
});

test('validation says unavailable instead of inventing classifier scores', async () => {
  requestJSON.mockResolvedValue({ terms: [], total: 0 });
  render(<LabelCandidateResults report={report} endpoint="/analyses/id" clusterId="c" />);
  await act(async () => { await Promise.resolve(); });
  fireEvent.click(screen.getByRole('button', { name: 'Validation' }));
  expect(screen.getByText('disabled: too few independent groups')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Ablation' }));
  expect(screen.getByText(/Unavailable: validation was disabled/)).toBeInTheDocument();
});
