import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ExperimentalBenchmarkPage from './ExperimentalBenchmarkPage';
import * as projects from '../api/projects';
import * as api from '../api/client';
import * as jobs from '../api/jobs';

jest.mock('../api/projects');
jest.mock('../api/client');
jest.mock('../api/jobs');
jest.mock('../components/common/HelpDrawer', () => () => null);
jest.mock('../components/visualization/ExperimentalBenchmarkResults', () => ({ result }) => <div data-testid="results">{result.metadata.name}</div>);

const choices = {
  states: ['s1', 's2'].map((state_id) => ({ state_id, name: state_id, labels: [state_id === 's1' ? 'A' : 'B'], n_frames: 1, descriptor_ready: true, assigned_samples: [{ sample_id: state_id, name: state_id }] })),
  models: [{ model_id: 'a', name: 'Model A' }, { model_id: 'b', name: 'Model B' }], md_samples: [],
  label_catalog: ['A', 'B'], label_schemes: [{ scheme_id: 'labels', name: 'User labels', kind: 'ordinal', revision: 1, categories: ['arbitrary-low', 'arbitrary-high'], labels: { s1: 'arbitrary-low', s2: 'arbitrary-high' } }],
};

beforeEach(() => {
  jest.clearAllMocks();
  projects.fetchSystem.mockResolvedValue({ metastable_clusters: [{ cluster_id: 'c', path: 'cluster.npz', name: 'Cluster' }] });
  projects.fetchClusterAnalyses.mockResolvedValue({ analyses: [{ analysis_id: 'saved', name: 'Saved benchmark', state_ids: ['s1', 's2'], parameters: { contrasts: [{}] } }] });
  projects.fetchClusterUiSetups.mockResolvedValue({ setups: [{ setup_id: 'region', name: 'Helix 6' }] });
  api.requestJSON.mockImplementation((url) => Promise.resolve(url.includes('/context') ? choices : url.includes('/analyses/saved') ? { metadata: { name: 'Immutable benchmark' } } : { job_id: 'queued' }));
  jobs.fetchJobStatus.mockImplementation(() => new Promise(() => {}));
  api.downloadArchive.mockResolvedValue(undefined);
});
function page(path = '/projects/p/systems/s/experimental_benchmarks?cluster_id=c') {
  return render(<MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes>
    <Route path="/projects/:projectId/systems/:systemId/experimental_benchmarks" element={<ExperimentalBenchmarkPage />} />
    <Route path="/projects/:projectId/systems/:systemId/experimental_benchmarks/:analysisId" element={<ExperimentalBenchmarkPage />} />
  </Routes></MemoryRouter>);
}
test('lists existing benchmarks and opens dedicated result route with download', async () => {
  page(); fireEvent.click(await screen.findByText('Saved benchmark'));
  expect(await screen.findByTestId('results')).toHaveTextContent('Immutable benchmark');
  fireEvent.click(screen.getByRole('button', { name: /Download CSV/ }));
  await waitFor(() => expect(api.downloadArchive).toHaveBeenCalledWith(
    '/projects/p/systems/s/experimental-benchmarks/analyses/saved/download?cluster_id=c', 'benchmark-saved.zip'));
  expect(screen.getByTestId('results')).toHaveTextContent('Immutable benchmark');
});

test('archive download shows progress and reports errors without navigating away', async () => {
  let rejectDownload;
  api.downloadArchive.mockImplementation(() => new Promise((resolve, reject) => { rejectDownload = reject; }));
  page('/projects/p/systems/s/experimental_benchmarks/saved?cluster_id=c');
  await screen.findByTestId('results');
  fireEvent.click(screen.getByRole('button', { name: /Download CSV/ }));
  expect(screen.getByRole('button', { name: 'Preparing download...' })).toBeDisabled();
  rejectDownload(new Error('The download did not return a ZIP archive.'));
  expect(await screen.findByText('The download did not return a ZIP archive.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Download CSV/ })).toBeEnabled();
  expect(screen.getByTestId('results')).toHaveTextContent('Immutable benchmark');
});
test('run hyperparameters stay in the popup and submit a background benchmark', async () => {
  page(); await screen.findByText('Saved benchmark');
  await waitFor(() => expect(api.requestJSON).toHaveBeenCalledWith(expect.stringMatching(/context/)));
  fireEvent.click(screen.getByRole('button', { name: /New benchmark/ }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('Model contrasts')).toBeInTheDocument();
  expect(within(dialog).queryByLabelText('Label A')).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByLabelText('Include s1'));
  fireEvent.click(within(dialog).getByLabelText('Include s2'));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Run benchmark' }));
  await waitFor(() => expect(api.requestJSON).toHaveBeenCalledWith(expect.stringMatching(/experimental-benchmarks\/analyses$/), expect.objectContaining({ method: 'POST', body: expect.objectContaining({ state_ids: ['s1', 's2'], state_label_pair: null, positive_label: null, fingerprint_mode: 'standardized' }) })));
});

test('saved regional scope and edge mode request derived results and can restore whole protein', async () => {
  page('/projects/p/systems/s/experimental_benchmarks/saved?cluster_id=c');
  await screen.findByTestId('results');
  await screen.findByRole('option', { name: 'Helix 6' });
  fireEvent.change(screen.getByLabelText('Saved residue selection'), { target: { value: 'region' } });
  await waitFor(() => expect(api.requestJSON).toHaveBeenCalledWith(expect.stringMatching(/residue_selection_setup_id=region&edge_mode=incident/)));
  fireEvent.change(screen.getByLabelText('Interactions'), { target: { value: 'internal' } });
  await waitFor(() => expect(api.requestJSON).toHaveBeenCalledWith(expect.stringMatching(/residue_selection_setup_id=region&edge_mode=internal/)));
  fireEvent.change(screen.getByLabelText('Saved residue selection'), { target: { value: '' } });
  await screen.findByTestId('results');
  expect(api.requestJSON.mock.calls.at(-1)[0]).toMatch(/analyses\/saved\?cluster_id=c$/);
});
test('labels are managed on states rather than a per-analysis scheme editor', async () => {
  page(); await screen.findByText('Saved benchmark');
  expect(screen.queryByRole('button', { name: /Label schemes/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /New benchmark/ }));
  fireEvent.click(screen.getByLabelText('Select structures by two labels (optional grouping and AUC)'));
  expect(within(screen.getByRole('dialog')).getByText(/All matching states are included automatically/)).toBeInTheDocument();
});

test('optional label grouping still submits the complete selected pair', async () => {
  page(); await screen.findByText('Saved benchmark');
  fireEvent.click(screen.getByRole('button', { name: /New benchmark/ }));
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByLabelText('Select structures by two labels (optional grouping and AUC)'));
  fireEvent.change(within(dialog).getByLabelText('Label A'), { target: { value: 'A' } });
  fireEvent.change(within(dialog).getByLabelText('Label B'), { target: { value: 'B' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Run benchmark' }));
  await waitFor(() => expect(api.requestJSON).toHaveBeenCalledWith(expect.stringMatching(/experimental-benchmarks\/analyses$/), expect.objectContaining({
    method: 'POST', body: expect.objectContaining({ state_ids: [], state_label_pair: ['A', 'B'] }),
  })));
});

test('no label catalog or state tags are needed to select all static structures', async () => {
  api.requestJSON.mockImplementation((url) => Promise.resolve(url.includes('/context') ? {
    ...choices, label_catalog: [], states: choices.states.map((s) => ({ ...s, labels: [] })),
  } : { job_id: 'queued' }));
  page(); await screen.findByText('Saved benchmark');
  fireEvent.click(screen.getByRole('button', { name: /New benchmark/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Select all static states' }));
  expect(screen.getByRole('button', { name: 'Run benchmark' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Run benchmark' }));
  await waitFor(() => expect(api.requestJSON).toHaveBeenCalledWith(expect.stringMatching(/experimental-benchmarks\/analyses$/), expect.objectContaining({
    body: expect.objectContaining({ state_ids: ['s1', 's2'], state_label_pair: null }),
  })));
});

test('updating the selected benchmark reloads results even though the analysis ID is unchanged', async () => {
  projects.fetchClusterAnalyses.mockResolvedValue({ analyses: [{ analysis_id: 'saved', analysis_type: 'experimental_structure_benchmark', name: 'Saved benchmark' }] });
  let loads = 0;
  api.requestJSON.mockImplementation((url, options) => {
    if (url.includes('/analysis-updates')) return Promise.resolve(options?.method === 'POST' ? { job_id: 'update' } : { analyses: [{
      analysis_id: 'saved', analysis_type: 'experimental_structure_benchmark', source_revision: 'snapshot',
      missing_states: [{ state_id: 'new', name: 'New structure', eligible: true, n_frames: 1 }],
    }] });
    if (url.includes('/context')) return Promise.resolve(choices);
    if (url.includes('/analyses/saved')) return Promise.resolve({ metadata: { name: ++loads === 1 ? 'Before update' : 'After update' } });
    return Promise.resolve({});
  });
  jobs.fetchJobStatus.mockResolvedValue({ status: 'finished', result: { results: { analysis_id: 'saved' } } });
  page('/projects/p/systems/s/experimental_benchmarks/saved?cluster_id=c');
  expect(await screen.findByTestId('results')).toHaveTextContent('Before update');
  fireEvent.click(await screen.findByRole('button', { name: 'Review & update' }));
  fireEvent.click(screen.getByRole('button', { name: 'Update with 1 states' }));
  await waitFor(() => expect(screen.getByTestId('results')).toHaveTextContent('After update'));
  expect(loads).toBeGreaterThan(1);
});

test('energy term selector works without a region and preserves regional edge policy', async () => {
  page('/projects/p/systems/s/experimental_benchmarks/saved?cluster_id=c');
  await screen.findByTestId('results');
  fireEvent.change(screen.getByLabelText('Energy terms'), { target: { value: 'nodes' } });
  await waitFor(() => expect(api.requestJSON).toHaveBeenCalledWith(expect.stringMatching(/cluster_id=c&term_mode=nodes$/)));
  await screen.findByRole('option', { name: 'Helix 6' });
  fireEvent.change(screen.getByLabelText('Saved residue selection'), { target: { value: 'region' } });
  expect(screen.queryByLabelText('Interactions')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Energy terms'), { target: { value: 'edges' } });
  fireEvent.change(screen.getByLabelText('Interactions'), { target: { value: 'internal' } });
  await waitFor(() => expect(api.requestJSON).toHaveBeenCalledWith(expect.stringMatching(/residue_selection_setup_id=region&edge_mode=internal&term_mode=edges$/)));
  fireEvent.change(screen.getByLabelText('Energy terms'), { target: { value: 'both' } });
  await waitFor(() => expect(api.requestJSON).toHaveBeenCalledWith(expect.stringMatching(/residue_selection_setup_id=region&edge_mode=internal$/)));
});
