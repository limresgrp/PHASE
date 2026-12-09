import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import StateLabelsEditor, { StateLabelInput } from './StateLabelsEditor';
import StateLabelPairSelector, { labelCohort } from './StateLabelPairSelector';

test('selects existing labels and saves state assignments explicitly', async () => {
  const save = jest.fn().mockResolvedValue({});
  render(<StateLabelsEditor state={{ state_id: 's', name: 'State', labels: ['Antagonist'] }} catalog={['Antagonist', 'ZMA']} onSave={save} />);
  fireEvent.click(screen.getByText('Edit state labels'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ZMA' } });
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save labels' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('s', ['Antagonist', 'ZMA']));
});

test('automatic membership includes all tagged states, ignores extra tags and blocks overlap until excluded', () => {
  const states = [{ state_id: 'a', name: 'a', labels: ['A', 'ligand'] }, { state_id: 'b', name: 'b', labels: ['B'] }, { state_id: 'c', name: 'c', labels: ['A', 'B'] }];
  expect(labelCohort(states, ['A', 'B']).valid).toBe(false);
  const cohort = labelCohort(states, ['A', 'B'], 'exclude');
  expect(cohort.valid).toBe(true);
  expect(cohort.states.map((s) => s.state_id)).toEqual(['a', 'b']);
  const change = jest.fn();
  render(<StateLabelPairSelector states={states} catalog={['A', 'B']} pair={['A', 'B']} onChange={() => {}} overlapPolicy="error" onOverlapChange={change} />);
  fireEvent.click(screen.getByRole('checkbox'));
  expect(change).toHaveBeenCalledWith('exclude');
});

test('assignment offers only existing unselected labels and directs creation to System Labels', () => {
  const change = jest.fn();
  const { rerender } = render(<StateLabelInput value={['Antagonist']} catalog={['Antagonist', 'ZMA']} onChange={change} />);
  expect(screen.getAllByRole('option').map((option) => option.value)).toEqual(['', 'ZMA']);
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove label Antagonist' }));
  expect(change).toHaveBeenCalledWith([]);
  rerender(<StateLabelInput value={[]} catalog={[]} onChange={change} />);
  expect(screen.getByRole('combobox')).toBeDisabled();
  expect(screen.getByText(/Create new ones in the System page's Labels section/)).toBeInTheDocument();
});
