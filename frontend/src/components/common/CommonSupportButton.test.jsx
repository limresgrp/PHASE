import { fireEvent, render, screen } from '@testing-library/react';
import CommonSupportButton from './CommonSupportButton';
import { requestJSON } from '../../api/client';
jest.mock('../../api/client');

test('opens the saved support inventory and explains partially covered selections', async () => {
  requestJSON.mockResolvedValue({ residue_count: 1, total_residues: 2, edge_count: 0, total_edges: 1, support_mode: 'common_support',
    residues: [{ key: 'res_2', name: 'SER2' }], excluded: [{ key: 'res_3', name: 'ALA3' }],
    selections: [{ setup_id: 'PIF', name: 'PIF', covered: 1, total: 2, complete: false, excluded: [{ key: 'res_3', name: 'ALA3' }] }], note: 'Aligned observations, not necessarily identical amino acids.' });
  render(<CommonSupportButton projectId="p" systemId="s" clusterId="c" analysisType="delta_energy" analysisId="id" />);
  fireEvent.click(screen.getByRole('button', { name: 'Inspect common support' }));
  expect(await screen.findByText(/1 \/ 2 residues \| 0 \/ 1 interactions/)).toBeInTheDocument();
  expect(screen.getByText(/Partially covered/)).toBeInTheDocument();
  expect(screen.getByText('Excluded: ALA3 (res_3)')).toBeInTheDocument();
  expect(requestJSON).toHaveBeenCalledWith(expect.stringContaining('/analyses/delta_energy/id/support'));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('older analyses explain the need to rerun rather than inventing common residues', async () => {
  requestJSON.mockRejectedValue(new Error('Older analysis has no frozen support; rerun it.'));
  render(<CommonSupportButton analysisId="id" />);
  fireEvent.click(screen.getByRole('button', { name: 'Inspect common support' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('rerun');
});
