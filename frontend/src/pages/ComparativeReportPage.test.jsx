import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ComparativeReportPage from './ComparativeReportPage';
import * as projects from '../api/projects';
import * as client from '../api/client';
import * as jobs from '../api/jobs';

jest.mock('../api/projects');
jest.mock('../api/client');
jest.mock('../api/jobs');
jest.mock('../components/common/HelpDrawer', () => () => null);
jest.mock('../components/comparative/ComparativeReportResults', () => ({ report }) => <p>{report.metadata.name}</p>);
const choices = { models: [{ model_id: 'a', name: 'A' }, { model_id: 'b', name: 'B' }], selections: [{ selection_id: 'r', name: 'Region', residue_indices: [0] }],
  states: ['One', 'Two'].map((name, i) => ({ state_id: `s${i}`, name, n_frames: 1, mapping_ready: true, coverage: 1 })) };

test('new report submits one job, shows progress, and links the existing selection workspace', async () => {
  projects.fetchSystem.mockResolvedValue({ metastable_clusters: [{ cluster_id: 'c', path: 'cluster.npz', name: 'Cluster' }] });
  projects.fetchClusterAnalyses.mockResolvedValue({ analyses: [] });
  client.requestJSON.mockImplementation((url, options) => Promise.resolve(options?.method === 'POST' ? { job_id: 'job' } : choices));
  jobs.fetchJobStatus.mockResolvedValue({ status: 'started', meta: { progress: 30, status: 'Computing missing scores' } });
  render(<MemoryRouter initialEntries={['/projects/p/systems/s/sampling/comparative_report?cluster_id=c']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path="/projects/:projectId/systems/:systemId/sampling/comparative_report" element={<ComparativeReportPage />} /></Routes></MemoryRouter>);
  await waitFor(() => expect(screen.getByRole('button', { name: 'New report' })).toBeEnabled());
  expect(screen.getByRole('link', { name: 'Create or combine residue selections' })).toHaveAttribute('href', '/projects/p/systems/s/residue_selections?cluster_id=c');
  fireEvent.click(screen.getByRole('button', { name: 'New report' }));
  fireEvent.click(screen.getByLabelText('State One')); fireEvent.click(screen.getByLabelText('State Two')); fireEvent.click(screen.getByLabelText(/Region/));
  fireEvent.click(screen.getByRole('button', { name: 'Build report' }));
  await waitFor(() => expect(client.requestJSON).toHaveBeenCalledWith(expect.stringMatching(/comparative-reports\/analyses$/), expect.objectContaining({ method: 'POST', body: expect.objectContaining({ state_ids: ['s0', 's1'], selection_ids: ['r'] }) })));
  expect(await screen.findByText(/Computing missing scores.*30%/)).toBeInTheDocument();
});
