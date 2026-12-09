import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SystemLabelsPanel from './SystemLabelsPanel';
import { createSystemLabel } from '../../api/projects';

jest.mock('../../api/projects', () => ({ createSystemLabel: jest.fn() }));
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
