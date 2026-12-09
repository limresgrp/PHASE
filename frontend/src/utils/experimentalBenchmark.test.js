import { axisPairs, benchmarkTraces, discordancePairs, benchmarkLabelStyle, benchmarkDisplayLabels } from './experimentalBenchmark';
const result = {
  states: [{ state_id: 's', name: 'Structure' }, { state_id: 't', name: 'Other' }],
  label_scheme: { categories: ['User category'] },
  scores: [
    { state_id: 's', axis: 0, label: 'User category', raw_score: -100, common_score: -2, raw_rank: 0, common_rank: .25, observed_nodes: 10, observed_edges: 3 },
    { state_id: 's', axis: 1, label: 'User category', raw_score: 200, common_score: 3, raw_rank: 1, common_rank: .75, observed_nodes: 10, observed_edges: 4 },
    { state_id: 't', axis: 0, label: null, raw_score: null, common_score: null, raw_rank: null, common_rank: null },
    { state_id: 't', axis: 1, label: null, raw_score: 10, common_score: 2, raw_rank: 0, common_rank: 0 },
  ],
  discordance: [{ state_a: 's', state_b: 't', global_rank_difference: .1, local_distance: 3 },
    { state_a: 's', state_b: 'u', global_rank_difference: null, local_distance: 5 }],
};
test('generates all unordered axis pairs', () => {
  expect(axisPairs(3)).toEqual([[0, 1], [0, 2], [1, 2]]);
  expect(axisPairs(1)).toEqual([]);
});
test('maps ranks only, includes raw/common support in hover, and excludes null coordinates', () => {
  const traces = benchmarkTraces(result, 0, 1);
  expect(traces).toHaveLength(1);
  expect(traces[0].x).toEqual([.25]);
  expect(traces[0].y).toEqual([.75]);
  expect(traces[0].customdata[0]).toContain(-100);
  expect(benchmarkTraces(result, 0, 1, 'raw')[0].x).toEqual([0]);
});
test('display discordance thresholds are numeric criteria, never impute null to zero', () => {
  expect(discordancePairs(result, .2, 2)).toHaveLength(1);
  expect(discordancePairs(result, .05, 2)).toHaveLength(0);
});

test('state labels style rank maps independently from frozen analysis groups', () => {
  const annotated = { ...result, states: [{ ...result.states[0], labels: ['ZMA', 'Antagonist'] }, result.states[1]] };
  const traces = benchmarkTraces(annotated, 0, 1, 'common', {
    byStateLabel: true, styles: { '"Antagonist"': { color: '#123456', symbol: 'star' } },
  });
  expect(traces).toHaveLength(1);
  expect(traces[0].name).toBe('Antagonist');
  expect(traces[0].marker).toMatchObject({ color: '#123456', symbol: 'star' });
  expect(traces[0].x).toEqual([.25]);
  expect(traces[0].customdata[0][15]).toBe('ZMA, Antagonist');
  expect(benchmarkTraces(annotated, 0, 1)[0].name).toBe('User category');
});

test('unlabelled points remain visible and extended palette produces valid colors', () => {
  const traces = benchmarkTraces({ ...result, states: [{ ...result.states[0], labels: [] }] }, 0, 1, 'common', { byStateLabel: true });
  expect(traces[0].name).toBe('Unlabelled');
  expect(traces[0].marker.color).toBe('#6b7280');
  expect(benchmarkLabelStyle(40).color).toMatch(/^#[0-9a-f]{6}$/);
});

test('label hierarchy falls back on hiding and never changes ranks or hover tags', () => {
  const annotated = { ...result, states: [{ ...result.states[0], labels: ['full_agonist', 'coupling_partner'] }] };
  const options = { byStateLabel: true, labelOrder: ['coupling_partner', 'full_agonist'] };
  const first = benchmarkTraces(annotated, 0, 1, 'common', options)[0];
  expect(first.name).toBe('coupling_partner');
  const fallback = benchmarkTraces(annotated, 0, 1, 'common', { ...options, hiddenLabels: ['coupling_partner'] })[0];
  expect(fallback.name).toBe('full_agonist');
  expect(fallback.x).toEqual(first.x);
  expect(fallback.y).toEqual(first.y);
  expect(fallback.customdata[0][15]).toBe('full_agonist, coupling_partner');
  expect(benchmarkTraces(annotated, 0, 1, 'common', { ...options, hiddenLabels: ['coupling_partner', 'full_agonist'] })).toEqual([]);
});

test('styles stay bound to label when hierarchy changes and lower-priority tags remain editable', () => {
  const annotated = { ...result, states: [{ ...result.states[0], labels: ['A', 'B'] }] };
  expect(benchmarkDisplayLabels(annotated)).toEqual(['A', 'B']);
  const base = benchmarkTraces(annotated, 0, 1, 'common', { byStateLabel: true, labelOrder: ['B', 'A'] });
  const fallback = benchmarkTraces(annotated, 0, 1, 'common', { byStateLabel: true, hiddenLabels: ['A'] });
  expect(base[0].marker).toEqual(fallback[0].marker);
  expect(benchmarkDisplayLabels(annotated, ['removed', 'B'])).toEqual(['B', 'A']);
});

test('genuinely unlabelled structures can be hidden separately', () => {
  const annotated = { ...result, states: [result.states[0]] };
  expect(benchmarkTraces(annotated, 0, 1, 'common', { byStateLabel: true, hiddenLabels: [null] })).toEqual([]);
});
