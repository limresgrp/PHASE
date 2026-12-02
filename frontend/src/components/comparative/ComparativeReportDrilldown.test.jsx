import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ComparativeReportDrilldown from './ComparativeReportDrilldown';
import { requestJSON } from '../../api/client';

jest.mock('../../api/client');
jest.mock('react-plotly.js', () => ({ data }) => <div data-testid="plot">{JSON.stringify(data)}</div>);
jest.mock('../visualization/HotspotStructure', () => (props) => <div data-testid="structure">{JSON.stringify({ nodes: props.nodes, edges: props.edges, legend: props.legend, focus: props.focusKey, hover: props.formatRow(props.nodes[0] || props.edges[0]) })}</div>);
const report = { states: [{ state_id: 'a', name: 'Source' }, { state_id: 'b', name: 'Destination' }], selections: [{ selection_id: 'r', name: 'Region' }, { selection_id: 'other', name: 'Other' }] };
const detail = { selection_delta: 1, node_delta: 3, edge_delta: -2, residue_keys: ['res_2_SER', 'res_3_ALA'], edges: [[0, 1]],
  nodes: [{ index: 0, key: 'res_2_SER', label: 'SER_2', delta: 3, source: 1, destination: 4, common_support: true }, { index: 1, key: 'res_3_ALA', label: 'ALA_3', delta: null, source: null, destination: 2, common_support: false }],
  interactions: [{ index: 0, keys: ['res_2_SER', 'res_3_ALA'], label: 'SER_2 - ALA_3', delta: -2, source: 4, destination: 2, common_support: true }] };
const props = { endpoint: '/reports/id', clusterId: 'c', projectId: 'p', systemId: 's', report, pair: { i: 0, j: 1 }, regionId: 'r' };

beforeEach(() => { requestJSON.mockReset(); requestJSON.mockResolvedValue(detail); });

test('loads saved terms, filters display without changing totals, and maps signs correctly in lazy 3D', async () => {
  const onRegion = jest.fn();
  render(<ComparativeReportDrilldown {...props} onRegion={onRegion} />);
  await screen.findByText('SER_2');
  expect(requestJSON).toHaveBeenCalledWith('/reports/id/drilldown?cluster_id=c&state_a_id=a&state_b_id=b&selection_id=r');
  expect(screen.getByText(/Full region change: 1.00000/)).toHaveTextContent('nodes 3.00000; edges -2.00000');
  expect(screen.getByRole('link', { name: /focused residue/ })).toHaveAttribute('href', '/api/v1/reports/id/download?cluster_id=c&state_a_id=a&state_b_id=b&selection_id=r');
  expect(screen.queryByTestId('structure')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Open 3D view' }));
  const view = await screen.findByTestId('structure');
  const data = JSON.parse(view.textContent);
  expect(data.nodes[0].color).toBe(-3); // The shared viewer maps negative to blue: toward B.
  expect(data.edges[0].color).toBe(2);
  expect(data.legend).toContain('not absolute endpoint affinity');
  expect(data.hover).toContain('destination - source = 3.00000');
  fireEvent.click(screen.getByRole('button', { name: 'SER_2' }));
  expect(JSON.parse(view.textContent).focus).toBe('res_2_SER');
  fireEvent.change(screen.getByLabelText('Minimum absolute change'), { target: { value: 2.5 } });
  expect(screen.queryByRole('button', { name: 'SER_2 - ALA_3' })).not.toBeInTheDocument();
  expect(screen.getByText(/Full region change: 1.00000/)).toHaveTextContent('edges -2.00000');
  fireEvent.change(screen.getByLabelText('Drill-down region'), { target: { value: 'other' } });
  expect(onRegion).toHaveBeenCalledWith('other');
});

test('pair changes reload their own decomposition and stale responses are ignored', async () => {
  let resolve;
  requestJSON.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  const { rerender } = render(<ComparativeReportDrilldown {...props} />);
  rerender(<ComparativeReportDrilldown {...props} pair={{ i: 1, j: 0 }} />);
  await screen.findByText('SER_2');
  await waitFor(() => expect(requestJSON).toHaveBeenCalledWith(expect.stringContaining('state_a_id=b&state_b_id=a')));
  await act(async () => { resolve({ ...detail, nodes: [] }); });
  expect(screen.getByText('SER_2')).toBeInTheDocument();
});

test('API failures show an error rather than an empty score', async () => {
  requestJSON.mockRejectedValue(new Error('Report unavailable'));
  render(<ComparativeReportDrilldown {...props} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Report unavailable');
  expect(screen.queryByText(/Full region change/)).not.toBeInTheDocument();
});


test('raw paired terms are not wrongly filtered by the global common mask', async () => {
  requestJSON.mockResolvedValue({ ...detail, support_mode: 'raw', paired_delta: 3, source_only_total: 4, destination_only_total: 0, unmatched_delta: -4,
    nodes: [{ ...detail.nodes[0], common_support: false, included: true }], interactions: [] });
  render(<ComparativeReportDrilldown {...props} report={{ ...report, support_mode: 'raw' }} />);
  expect(await screen.findByRole('button', { name: 'SER_2' })).toBeInTheDocument();
  expect(screen.getByText(/Source-only observed total: 4.00000/)).toHaveTextContent('unmatched-coverage change: -4.00000');
});
