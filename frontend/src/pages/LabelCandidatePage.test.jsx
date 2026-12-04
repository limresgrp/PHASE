import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import LabelCandidatePage from './LabelCandidatePage';
import { fetchSystem } from '../api/projects';
import { requestJSON } from '../api/client';
import { fetchJobStatus } from '../api/jobs';

jest.mock('../api/projects');
jest.mock('../api/client');
jest.mock('../api/jobs');
jest.mock('../components/common/HelpDrawer', () => () => null);
jest.mock('../components/comparative/LabelCandidateResults', () => () => null);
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
