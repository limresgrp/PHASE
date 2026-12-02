import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import AnalysisStateUpdates from './AnalysisStateUpdates';
import { requestJSON } from '../../api/client';
import { fetchJobStatus } from '../../api/jobs';

jest.mock('../../api/client');
jest.mock('../../api/jobs');

const analyses = [{ analysis_id: 'original', analysis_type: 'delta_energy', name: 'INzma / FANG' }];
const coverage = { analyses: [{ ...analyses[0], source_revision: 'snapshot', missing_states: [
  { state_id: 'pdb', name: 'New PDB', eligible: true, needs_assignment: true, n_frames: 1 },
  { state_id: 'md', name: 'New MD', eligible: true, needs_assignment: false, n_frames: 1000 },
  { state_id: 'unbuilt', name: 'Unbuilt', eligible: false, n_frames: 0, reason: 'Build descriptors first.' },
] }] };
const page = (props = {}) => render(<AnalysisStateUpdates projectId="p" systemId="s" clusterId="c" analyses={analyses} {...props} />);

beforeEach(() => {
  jest.clearAllMocks();
  requestJSON.mockImplementation((url, options) => Promise.resolve(options?.method === 'POST' ? { job_id: 'update' } : coverage));
  fetchJobStatus.mockImplementation(() => new Promise(() => {}));
});

test('shows absent states, reasons and offers a selection without changing analysis hyperparameters', async () => {
  page();
  fireEvent.click(await screen.findByRole('button', { name: 'Review & update' }));
  const dialog = screen.getByRole('dialog', { name: 'Update analysis states' });
  expect(screen.getByText('3 states not included · 2 ready to add')).toBeInTheDocument();
  expect(within(dialog).getByLabelText(/Unbuilt/)).toBeDisabled();
  expect(within(dialog).getByText('Build descriptors first.')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByLabelText(/New MD/));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Update with 1 states' }));
  await waitFor(() => expect(requestJSON).toHaveBeenCalledWith(expect.stringMatching(/analysis-updates\/delta_energy\/original$/), {
    method: 'POST', body: { state_ids: ['pdb'], source_revision: 'snapshot' },
  }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(await screen.findByText(/Update queued/)).toBeInTheDocument();
});

test('refreshes the same analysis through callback and rechecks coverage', async () => {
  const onUpdated = jest.fn();
  fetchJobStatus.mockResolvedValue({ status: 'finished', result: { results: { analysis_id: 'original' } } });
  page({ onUpdated });
  fireEvent.click(await screen.findByRole('button', { name: 'Review & update' }));
  fireEvent.click(screen.getByRole('button', { name: 'Update with 2 states' }));
  await waitFor(() => expect(onUpdated).toHaveBeenCalledWith({ analysis_id: 'original' }));
  expect(screen.getByText(/The existing result was replaced/)).toBeInTheDocument();
  expect(await screen.findByText(/Updated analysis ready/)).toBeInTheDocument();
  expect(requestJSON.mock.calls.filter(([, options]) => !options).length).toBe(2);
});

test('reports submission and worker errors rather than presenting an update as successful', async () => {
  requestJSON.mockImplementation((url, options) => options?.method === 'POST' ? Promise.reject(new Error('Analysis changed. Refresh.')) : Promise.resolve(coverage));
  page();
  fireEvent.click(await screen.findByRole('button', { name: 'Review & update' }));
  fireEvent.click(screen.getByRole('button', { name: 'Update with 2 states' }));
  await waitFor(() => expect(screen.getAllByText('Analysis changed. Refresh.').length).toBeGreaterThan(0));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  requestJSON.mockResolvedValue({ job_id: 'update' });
  fetchJobStatus.mockResolvedValue({ status: 'failed', meta: { error: 'Assignment failed' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update with 2 states' }));
  expect(await screen.findByText('Assignment failed')).toBeInTheDocument();
});

test('lists only analyses with uncovered states, including states not ready to add', async () => {
  const complete = { analysis_id: 'complete', analysis_type: 'delta_energy', name: 'Already covered' };
  const parameter = { analysis_id: 'parameter', analysis_type: 'model_pair_hotspots', name: 'Parameter only' };
  const blocked = { analysis_id: 'blocked', analysis_type: 'delta_energy', name: 'Needs descriptors' };
  requestJSON.mockResolvedValue({ analyses: [...coverage.analyses,
    { ...complete, missing_states: [] },
    { ...parameter, missing_states: [], not_applicable: 'No state evaluation.' },
    { ...blocked, missing_states: [{ state_id: 'unbuilt', eligible: false }] },
  ] });
  page({ analyses: [...analyses, complete, parameter, blocked] });
  expect(await screen.findByText('Needs descriptors')).toBeInTheDocument();
  expect(screen.getByText('INzma / FANG')).toBeInTheDocument();
  expect(screen.queryByText('Already covered')).not.toBeInTheDocument();
  expect(screen.queryByText('Parameter only')).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Review & update' })).toHaveLength(2);
});

test('keeps a compact empty message and manual check when all analyses are covered', async () => {
  requestJSON.mockResolvedValue({ analyses: [{ ...analyses[0], missing_states: [] }] });
  page();
  expect(await screen.findByText('No analyses with uncovered states.')).toBeInTheDocument();
  expect(screen.queryByText('INzma / FANG')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Review & update' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Check' })).toBeEnabled();
});

test('failed checks are reported without listing them as uncovered or fully covered', async () => {
  requestJSON.mockResolvedValue({ analyses: [{ ...analyses[0], missing_states: [], error: 'Unreadable metadata' }] });
  page();
  expect(await screen.findByRole('alert')).toHaveTextContent('Coverage unavailable for 1 analyses');
  expect(screen.queryByText('INzma / FANG')).not.toBeInTheDocument();
  expect(screen.queryByText('No analyses with uncovered states.')).not.toBeInTheDocument();
});
