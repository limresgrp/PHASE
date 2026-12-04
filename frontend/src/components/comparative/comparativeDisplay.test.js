import { orientPair, changeColor, coverageText } from './comparativeDisplay';

test('reversing a focused pair flips signs only, preserves missing values and does not mutate saved results', () => {
  const report = { states: [{ state_id: 'a', name: 'First' }, { state_id: 'b', name: 'Second' }],
    pairs: [{ i: 0, j: 1, global_delta: 4, selections: [{ name: 'Region', delta: -3, absolute_change: 3, share_absolute_selected_change: 1 }, { name: 'Missing', delta: null }] }] };
  const before = JSON.stringify(report);
  const reverse = orientPair(report, 1, 0);
  expect(reverse.global_delta).toBe(-4);
  expect(reverse.selections[0]).toEqual(expect.objectContaining({ delta: 3, absolute_change: 3, share_absolute_selected_change: 1 }));
  expect(reverse.selections[1].delta).toBeNull();
  expect(reverse.state_a_id).toBe('b');
  expect(reverse.state_b_id).toBe('a');
  expect(reverse.explanation).toContain('Second to First');
  expect(JSON.stringify(report)).toBe(before);
  expect(orientPair(report, 0, 0)).toBeNull();
});

test('missing/zero changes are neutral and absent term types are not described as zero coverage', () => {
  expect(changeColor(null)).not.toBe(changeColor(1));
  expect(changeColor(0)).not.toBe(changeColor(-1));
  expect(coverageText(0, 0)).toBe('Not scored');
  expect(coverageText(4, 5)).toBe('4/5 (80%)');
});

test('named explanations distinguish two model endpoints from the two compared PDBs', () => {
  const { comparisonNames, contributionMeaning, namedSummary } = require('./comparativeDisplay');
  const report = { metadata: { axis: { model_a_id: 'a', model_b_id: 'b' }, models: [{ model_id: 'a', name: 'INzma' }, { model_id: 'b', name: 'FANG' }] }, states: [{ name: '8GNG' }, { name: '3VG9' }] };
  const pair = { i: 0, j: 1, global_delta: 3, selections: [{ name: 'NPxxY', delta: 3 }, { name: 'DRY', delta: -2 }] };
  const names = comparisonNames(report, pair);
  expect(contributionMeaning(3, names, 'NPxxY')).toBe('NPxxY contributes +3 toward making 3VG9 more like FANG, relative to 8GNG.');
  expect(contributionMeaning(-2, names, 'DRY')).toBe('DRY contributes -2 toward making 3VG9 more like INzma, relative to 8GNG.');
  expect(contributionMeaning(null, names, 'Missing')).toContain('no supported comparison of 3VG9 against 8GNG');
  expect(contributionMeaning(0, names, 'Zero')).toContain('no score difference between 3VG9 and 8GNG');
  expect(namedSummary(report, pair)).toContain('does not classify either structure as absolutely like INzma or FANG');
});
