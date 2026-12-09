import { stateLabels, labelsText, plotText } from './stateLabels';

test('current complete labels override frozen tags, including explicitly cleared tags', () => {
  const state = { state_id: 's', labels: ['Old'] };
  expect(stateLabels(state, { s: { labels: ['Antagonist', 'ZMA'] } })).toEqual(['Antagonist', 'ZMA']);
  expect(labelsText(stateLabels(state, { s: { labels: [] } }))).toBe('None');
  expect(stateLabels(state)).toEqual(['Old']);
  expect(stateLabels({ state_id: 's' }, undefined, { s: ['Saved', 'Ligand'] })).toEqual(['Saved', 'Ligand']);
  expect(labelsText(stateLabels({ state_id: 's' }))).toBe('Not recorded');
});

test('label text in Plotly hover cannot be interpreted as HTML markup', () => {
  expect(plotText(labelsText(['A < B', 'G & protein']))).toBe('A &lt; B, G &amp; protein');
});
