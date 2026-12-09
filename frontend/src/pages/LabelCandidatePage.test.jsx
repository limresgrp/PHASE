import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import LabelCandidatePage from './LabelCandidatePage';
import { fetchSystem } from '../api/projects';
import { requestJSON } from '../api/client';
import { fetchJobStatus } from '../api/jobs';

jest.mock('../api/projects');
jest.mock('../api/client');
jest.mock('../api/jobs');
jest.mock('../components/common/HelpDrawer', () => () => null);
jest.mock('../components/comparative/LabelCandidateResults', () => ({ report, comparisonId, activeTab, onTabChange }) => <div data-testid="focused-comparison">{report.metadata.analysis_id}:{comparisonId}:{activeTab}<button onClick={() => onTabChange('3D')}>Show 3D</button></div>);
jest.mock('../components/comparative/LabelCandidateSetup', () => ({ onSubmit }) => <button onClick={() => onSubmit({})}>Submit discovery</button>);

test.each([
  [{ error: 'ModuleNotFoundError: missing workflow', meta: {} }, 'ModuleNotFoundError: missing workflow'],
  [{ meta: { error: 'No eligible comparisons' } }, 'No eligible comparisons'],
  [{ meta: {} }, 'Candidate job failed; check the worker logs for details.'],
])('displays the failure reason and job ID, including startup failures: %s', async (payload, message) => {
  jest.clearAllMocks();
  fetchSystem.mockResolvedValue({ metastable_clusters: [{ cluster_id: 'c', path: 'cluster.npz' }] });
  requestJSON.mockImplementation((path, options) => Promise.resolve(options?.method === 'POST' ? { job_id: 'candidate-job' } : { sources: [], analyses: [] }));
  fetchJobStatus.mockResolvedValue({ status: 'failed', ...payload });
  render(<MemoryRouter initialEntries={['/projects/p/systems/s/label-candidates?cluster_id=c']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path="/projects/:projectId/systems/:systemId/label-candidates" element={<LabelCandidatePage />} /></Routes></MemoryRouter>);
  const button = await screen.findByRole('button', { name: 'New analysis' });
  // Wait for the context request to enable the launcher.
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  fireEvent.click(screen.getByRole('button', { name: 'Submit discovery' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(`${message} (Job: candidate-job)`);
  expect(screen.getByRole('button', { name: 'New analysis' })).toBeEnabled();
});

test('browse label pairs across runs, choose alternative setups, preserve the view and delete only one run', async () => {
  jest.clearAllMocks();
  fetchSystem.mockResolvedValue({ metastable_clusters: [{ cluster_id: 'c', path: 'cluster.npz' }] });
  const pair = (target, reference, comparison_id = 'comparison-0') => ({ target, reference, comparison_id });
  let analyses = [
    { analysis_id: 'latest', name: 'Latest AB', comparisons: [pair('A', 'B')] },
    { analysis_id: 'ac', name: 'AC run', comparisons: [pair('A', 'C')] },
    { analysis_id: 'multi', name: 'Multiple pairs', comparisons: [pair('B', 'C'), pair('C', 'D', 'comparison-1')] },
    { analysis_id: 'older', name: 'Older AB', comparisons: [pair('A', 'B')] },
  ].map((run) => ({ ...run, state_ids: ['s0', 's1'], sources: [{}] }));
  requestJSON.mockImplementation((path, options) => {
    if (options?.method === 'DELETE') { analyses = analyses.filter((a) => !path.includes(`/analyses/${a.analysis_id}?`)); return Promise.resolve({ status: 'deleted' }); }
    return Promise.resolve(path.includes('/context?') ? { sources: [], analyses } : { metadata: { analysis_id: path.split('/analyses/')[1].split('?')[0] } });
  });
  render(<MemoryRouter initialEntries={['/projects/p/systems/s/label-candidates?cluster_id=c']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path="/projects/:projectId/systems/:systemId/label-candidates" element={<LabelCandidatePage />} /></Routes></MemoryRouter>);
  expect(await screen.findByTestId('focused-comparison')).toHaveTextContent('latest:comparison-0:Candidates');
  const pairs = screen.getByLabelText('Available label comparisons');
  expect(within(pairs).getAllByRole('option').map((option) => option.textContent)).toEqual(['No saved comparisons', 'A vs B', 'A vs C', 'B vs C', 'C vs D']);
  fireEvent.click(screen.getByRole('button', { name: 'Show 3D' }));
  fireEvent.change(pairs, { target: { value: JSON.stringify(['A', 'C']) } });
  await waitFor(() => expect(screen.getByTestId('focused-comparison')).toHaveTextContent('ac:comparison-0:3D'));
  expect(screen.queryByLabelText('Saved run for label comparison')).not.toBeInTheDocument();
  fireEvent.change(pairs, { target: { value: JSON.stringify(['C', 'D']) } });
  await waitFor(() => expect(screen.getByTestId('focused-comparison')).toHaveTextContent('multi:comparison-1:3D'));
  fireEvent.change(pairs, { target: { value: JSON.stringify(['B', 'C']) } });
  expect(screen.getByTestId('focused-comparison')).toHaveTextContent('multi:comparison-0:3D');
  fireEvent.change(pairs, { target: { value: JSON.stringify(['A', 'B']) } });
  await waitFor(() => expect(screen.getByTestId('focused-comparison')).toHaveTextContent('latest:comparison-0:3D'));
  fireEvent.change(screen.getByLabelText('Saved run for label comparison'), { target: { value: JSON.stringify(['older', 'comparison-0']) } });
  await waitFor(() => expect(screen.getByTestId('focused-comparison')).toHaveTextContent('older:comparison-0:3D'));
  fireEvent.click(screen.getByText('Manage saved runs & source data'));
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  const olderRun = screen.getAllByRole('article').find((article) => within(article).queryByRole('button', { name: 'Older AB' }));
  fireEvent.click(within(olderRun).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.getByTestId('focused-comparison')).toHaveTextContent('latest:comparison-0:3D'));
  expect(requestJSON.mock.calls.filter(([, opts]) => opts?.method === 'DELETE')).toHaveLength(1);
  confirm.mockRestore();
});
