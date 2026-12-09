import { fireEvent, render, screen } from '@testing-library/react';
import { StateSelectionComparison, GlobalComparison } from './ComparativeReportPlots';

jest.mock('react-plotly.js', () => ({ data, layout, onClick }) => <button data-testid="plot" onClick={() => onClick?.({ points: [{ x: 0, y: 2 }] })}>{JSON.stringify({ data, layout })}</button>);

test('state-region heatmap preserves nulls, uses numeric identities and a fixed symmetric scale across pages', () => {
  const report = { states: Array.from({ length: 45 }, (_, i) => ({ state_id: `s${i}`, name: 'Duplicate name' })),
    selections: [{ selection_id: 'r', name: 'Region' }], selection_scores: Array.from({ length: 45 }, (_, i) => [i === 0 ? null : i - 20]) };
  render(<StateSelectionComparison report={report} />);
  let plot = JSON.parse(screen.getByTestId('plot').textContent);
  expect(plot.data[0].z[0][0]).toBeNull();
  expect(plot.data[0].zmin).toBe(-24);
  expect(plot.data[0].zmax).toBe(24);
  expect(plot.data[0].y).toEqual(Array.from({ length: 40 }, (_, i) => i));
  fireEvent.click(screen.getByRole('button', { name: 'Next states' }));
  plot = JSON.parse(screen.getByTestId('plot').textContent);
  expect(plot.data[0].y).toEqual([40, 41, 42, 43, 44]);
  expect(plot.data[0].zmin).toBe(-24);
  expect(plot.layout.yaxis.title).toBe('State');
  expect(plot.layout.xaxis.title).toBe('Selected region');
});


test('matrix hover and click preserve row-first, column-second order, including reverse pairs', () => {
  const report = { metadata: { model_a_id: 'model-a', model_b_id: 'model-b', models: [{ model_id: 'model-a', name: 'INzma' }, { model_id: 'model-b', name: 'FANG' }] }, states: ['8GNG', '3VG9', '5G53'].map((name) => ({ name, state_id: name })), global_scores: [1, 2, 3], global_ranks: [0, .5, 1], global_delta: [[0, 1, 2], [-1, 0, 1], [-2, -1, 0]] };
  const onPair = jest.fn();
  render(<GlobalComparison report={report} onPair={onPair} />);
  const plots = screen.getAllByTestId('plot');
  const matrix = JSON.parse(plots[1].textContent).data[0];
  expect(matrix.customdata[2][0]).toEqual(['5G53', '8GNG', 3, 1, 'Not recorded', 'Not recorded']);
  expect(matrix.z[2][0]).toBe(-2);
  expect(matrix.text[2][0]).toContain('8GNG more like INzma, relative to 5G53');
  expect(matrix.text[0][2]).toContain('5G53 more like FANG, relative to 8GNG');
  expect(matrix.hovertemplate).toContain('First (row)');
  expect(matrix.hovertemplate).toContain('Second (column)');
  fireEvent.click(plots[1]);
  expect(onPair).toHaveBeenCalledWith(2, 0);
});
