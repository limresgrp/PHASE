import { render, screen, fireEvent } from '@testing-library/react';
import ExperimentalBenchmarkResults from './ExperimentalBenchmarkResults';

jest.mock('react-plotly.js', () => ({ data }) => <div data-testid="plot">{JSON.stringify(data)}</div>);
const result = {
  metadata: { name: 'Benchmark', parameters: {}, models: [], warnings: [] }, disclaimer: 'Quantitative evidence only',
  label_scheme: { name: 'Categorical', kind: 'categorical', categories: ['x'], labels: { s: 'x', t: 'x' } },
  axes: [{ axis: 0, name: 'A / B' }, { axis: 1, name: 'A / C' }],
  states: [{ state_id: 's', name: 'One' }, { state_id: 't', name: 'Two' }],
  scores: ['s', 't'].flatMap((state_id, i) => [0, 1].map((axis) => ({ state_id, state_name: state_id, label: 'x', axis,
    raw_score: 100 + i, common_score: 10 + i, raw_rank: i, common_rank: i }))),
  statistics: [{ axis: 0, variant: 'common', auc: { auc: .25, n: 2, positive: 'x', negative: 'y' } }],
  axis_redundancy: { rank_spearman: { matrix: [[1, 1], [1, 1]], n: [[2, 2], [2, 2]] } },
  axis_algebra: [], pcoa: { available: false, reason: 'Undefined correlation distance' },
  distance_matrices: { euclidean: [[0, 1], [1, 0]], correlation: [[0, null], [null, 0]] },
  global_threshold: .15, local_threshold: 1,
  discordance: [{ state_a: 's', state_b: 't', global_rank_difference: .1, local_distance: 2 }],
  hotspots: [{ nodes: [{ identity: 'SER2', score: 1 }], edges: [] }], hotspot_comparisons: [], coverage_qc: [],
};
test('renders all quantitative result tabs and handles undefined PCoA without crashing', () => {
  render(<ExperimentalBenchmarkResults result={result} />);
  expect(screen.getByText(/These are not probabilities/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Label statistics' }));
  expect(screen.getByText(/monotonic ordering, not linearity/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Axis relationships' }));
  expect(screen.getByText('Identical-support axis algebra')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Local fingerprints / PCoA' }));
  expect(screen.getByText('Undefined correlation distance')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Global / local differences' }));
  expect(screen.getByText('Pairs matching the supplied thresholds')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Hotspots' }));
  expect(screen.getByText('SER2')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Coverage QC' }));
  expect(screen.getByText(/not observed zeros/)).toBeInTheDocument();
});

test('unsupported common ranks explain the missing map instead of rendering an empty plot', () => {
  render(<ExperimentalBenchmarkResults result={{ ...result, scores: result.scores.map((s) => ({ ...s, common_rank: null })) }} />);
  expect(screen.getByText(/No supported ranks for this axis pair/)).toBeInTheDocument();
});

test('regional results explicitly identify the scope and interaction policy', () => {
  render(<ExperimentalBenchmarkResults result={{ ...result, projection: {
    selection: { name: 'Helix 6' }, node_count: 20, edge_count: 35, edge_mode: 'internal',
  } }} />);
  expect(screen.getByText(/Regional view: Helix 6/)).toHaveTextContent('20 residues');
  expect(screen.getByText(/Regional view: Helix 6/)).toHaveTextContent('both residues selected');
});

test('edges-only whole-protein results distinguish residue scope from enabled node terms', () => {
  render(<ExperimentalBenchmarkResults result={{ ...result, projection: {
    selected_residue_count: 300, node_count: 0, edge_count: 1000, edge_mode: 'incident', term_mode: 'edges',
  } }} />);
  const banner = screen.getByText(/Regional view: Whole protein/);
  expect(banner).toHaveTextContent('Edges only');
  expect(banner).toHaveTextContent('300 residues');
  expect(banner).toHaveTextContent('0 node terms');
});

test('one global support selector switches fingerprints and statistics as well as score maps', () => {
  const raw = { support_mode: 'raw', support_scope: 'per_state_observed_terms',
    pcoa: { available: false, reason: 'Raw missing features are not imputed' },
    statistics: [{ axis: 0, variant: 'raw', spearman: { coefficient: -.85, n: 2 } }],
    distance_matrices: { euclidean: [[0, 7], [7, 0]], correlation: [[0, null], [null, 0]] },
    local_threshold: 7 };
  render(<ExperimentalBenchmarkResults result={{ ...result, support_views: { raw } }} />);
  expect(screen.getByLabelText('Score support')).toHaveValue('common');
  fireEvent.change(screen.getByLabelText('Score support'), { target: { value: 'raw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Local fingerprints / PCoA' }));
  expect(screen.getByText('Raw missing features are not imputed')).toBeInTheDocument();
  expect(screen.getAllByTestId('plot').some((p) => p.textContent.includes('[[0,7],[7,0]]'))).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Label statistics' }));
  expect(screen.getByText('-0.8500')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Score support'), { target: { value: 'common' } });
  expect(screen.queryByText('-0.8500')).not.toBeInTheDocument();
});

test('state hovers and tables display all live tags while preserving the frozen analysis group', () => {
  render(<ExperimentalBenchmarkResults result={result} system={{ states: { s: { labels: ['Antagonist', 'ZMA'] }, t: { labels: [] } } }} />);
  fireEvent.click(screen.getByLabelText('Color and shape by state label'));
  const trace = JSON.parse(screen.getAllByTestId('plot')[0].textContent)[0];
  expect(trace.customdata[0][1]).toBe('x');
  expect(trace.customdata[0][15]).toBe('Antagonist, ZMA');
  expect(trace.customdata[1][15]).toBe('None');
  expect(trace.hovertemplate).toContain('All state labels');
  expect(screen.getByRole('columnheader', { name: 'Analysis group' })).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'All state labels' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Local fingerprints / PCoA' }));
  expect(screen.getByTestId('plot')).toHaveTextContent('Antagonist, ZMA');
});

test('label marker controls update all rank maps without changing coordinates', () => {
  render(<ExperimentalBenchmarkResults result={result} system={{ states: { s: { labels: ['ZMA', 'Antagonist'] }, t: { labels: ['Agonist'] } } }} />);
  const traces = () => JSON.parse(screen.getAllByTestId('plot')[0].textContent);
  expect(traces().map((t) => t.name)).toEqual(['Agonist', 'Antagonist']);
  const before = traces().map((t) => [t.x, t.y]);
  fireEvent.change(screen.getByLabelText('Color for Antagonist'), { target: { value: '#abcdef' } });
  fireEvent.change(screen.getByLabelText('Shape for Antagonist'), { target: { value: 'diamond' } });
  expect(traces()[1].marker).toMatchObject({ color: '#abcdef', symbol: 'diamond' });
  expect(traces().map((t) => [t.x, t.y])).toEqual(before);
  fireEvent.click(screen.getByRole('button', { name: 'Reset label styles' }));
  expect(traces()[1].marker.color).not.toBe('#abcdef');
});

test('label priority and visibility use the next visible tag consistently in maps and PCoA', () => {
  const annotated = { ...result,
    pcoa: { available: true, coordinates: [[0, 1], [1, 0]], positive_eigenvalue_fraction: [1, 0], negative_eigenvalue_fraction: 0 },
  };
  render(<ExperimentalBenchmarkResults result={annotated} system={{ states: { s: { labels: ['A', 'B'] }, t: { labels: [] } } }} />);
  fireEvent.click(screen.getByText('Label colors and marker shapes'));
  const traces = () => JSON.parse(screen.getAllByTestId('plot')[0].textContent);
  const groupFor = (id) => traces().find((trace) => trace.customdata.some((point) => point[14] === id));
  expect(groupFor('s').name).toBe('A');
  fireEvent.change(screen.getByLabelText('Color for B'), { target: { value: '#123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Raise priority of B' }));
  expect(groupFor('s').name).toBe('B');
  expect(groupFor('s').marker.color).toBe('#123456');
  fireEvent.click(screen.getByLabelText('Show label B'));
  expect(groupFor('s').name).toBe('A');
  expect(groupFor('s').customdata[0][15]).toBe('A, B');
  fireEvent.click(screen.getByLabelText('Show label A'));
  expect(groupFor('s')).toBeUndefined();
  expect(groupFor('t').name).toBe('Unlabelled');
  fireEvent.click(screen.getByRole('button', { name: 'Local fingerprints / PCoA' }));
  expect(groupFor('s')).toBeUndefined();
  expect(groupFor('t').name).toBe('Unlabelled');
  fireEvent.click(screen.getByRole('button', { name: 'Rank maps & scores' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reset label priority and visibility' }));
  expect(groupFor('s').name).toBe('A');
  expect(screen.getByLabelText('Color for B')).toHaveValue('#123456');
});

test('saved complete tags remain available without a current system, and PCoA preserves them', () => {
  const saved = { ...result, label_scheme: { ...result.label_scheme, state_labels: { s: ['Antagonist', 'ZMA'], t: ['Other'] } },
    pcoa: { available: true, coordinates: [[0, 1], [1, 0]], positive_eigenvalue_fraction: [1, 0], negative_eigenvalue_fraction: 0 } };
  render(<ExperimentalBenchmarkResults result={saved} />);
  fireEvent.click(screen.getByRole('button', { name: 'Local fingerprints / PCoA' }));
  const trace = JSON.parse(screen.getAllByTestId('plot')[0].textContent)[0];
  expect(trace.customdata[0][15]).toBe('Antagonist, ZMA');
  expect(trace.hovertemplate).toContain('All state labels');
});
