import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SystemLabelsPanel from './SystemLabelsPanel';
import { createSystemLabel, deleteSystemLabel } from '../../api/projects';

jest.mock('../../api/projects', () => ({ createSystemLabel: jest.fn(), deleteSystemLabel: jest.fn() }));
beforeEach(() => { jest.clearAllMocks(); });

test('creates catalog labels separately and displays assignment counts', async () => {
  createSystemLabel.mockResolvedValue({});
  const refresh = jest.fn().mockResolvedValue({});
  render(<SystemLabelsPanel projectId="p" systemId="s" catalog={['Antagonist']} states={[{ name: 'State A', labels: ['Antagonist'] }]} onChanged={refresh} />);
  expect(screen.getByTitle('State A')).toHaveTextContent('Antagonist (1)');
  fireEvent.change(screen.getByLabelText('New label'), { target: { value: ' ZMA ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create label' }));
  await waitFor(() => expect(createSystemLabel).toHaveBeenCalledWith('p', 's', 'ZMA'));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole('status')).toHaveTextContent('ready to assign');
  expect(screen.getByLabelText('New label')).toHaveValue('');
});

test('blocks duplicate labels and reports creation errors without losing text', async () => {
  createSystemLabel.mockRejectedValue(new Error('Permission denied'));
  render(<SystemLabelsPanel catalog={['Inverse agonist']} onChanged={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('New label'), { target: { value: ' INVERSE   agonist ' } });
  expect(screen.getByRole('button', { name: 'Create label' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('New label'), { target: { value: 'ZMA' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create label' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Permission denied');
  expect(screen.getByLabelText('New label')).toHaveValue('ZMA');
});


test('deletes a label after confirming cascading removal, then refreshes state assignments', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  deleteSystemLabel.mockResolvedValue({});
  const refresh = jest.fn().mockResolvedValue({});
  render(<SystemLabelsPanel projectId="p" systemId="s" catalog={['Antagonist']} states={[{ name: 'State A', labels: ['Antagonist'] }]} onChanged={refresh} />);
  fireEvent.click(screen.getByRole('button', { name: 'Delete label Antagonist' }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('removed from 1 state(s)'));
  await waitFor(() => expect(deleteSystemLabel).toHaveBeenCalledWith('p', 's', 'Antagonist'));
  expect(await screen.findByRole('status')).toHaveTextContent('deleted and removed');
  expect(refresh).toHaveBeenCalledTimes(1);
  confirm.mockRestore();
});

test('cancelled deletion leaves labels untouched', () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<SystemLabelsPanel catalog={['Unused']} onChanged={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Delete label Unused' }));
  expect(deleteSystemLabel).not.toHaveBeenCalled();
  confirm.mockRestore();
});
