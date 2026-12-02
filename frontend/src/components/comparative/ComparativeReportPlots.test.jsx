import { fireEvent, render, screen } from '@testing-library/react';
import { StateSelectionComparison } from './ComparativeReportPlots';

jest.mock('react-plotly.js', () => ({ data, layout }) => <div data-testid="plot">{JSON.stringify({ data, layout })}</div>);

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
