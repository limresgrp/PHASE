// Display orientation never changes the stored decomposition or support mask.
export function orientPair(report, first, second) {
  const stored = report.pairs.find((pair) => (pair.i === first && pair.j === second) || (pair.i === second && pair.j === first));
  if (!stored) return null;
  if (stored.i === first) return stored;
  const flip = (value) => value == null ? null : -value;
  const selections = stored.selections.map((row) => ({ ...row, delta: flip(row.delta) }));
  const positive = selections.find((row) => row.delta > 0);
  const negative = selections.find((row) => row.delta < 0);
  const summary = [`${report.states[first].name} to ${report.states[second].name}: score(second) - score(first).`];
  if (positive) summary.push(`Largest positive regional change: ${positive.name} (second higher, toward model B).`);
  if (negative) summary.push(`Largest negative regional change: ${negative.name} (second lower, toward model A).`);
  summary.push('The original scoring support is unchanged.');
  const reverseStats = (stats) => stats && ({ ...stats, net: flip(stats.net), positive: flip(stats.negative), negative: flip(stats.positive) });
  const balance = stored.balance && { total: reverseStats(stored.balance.total), nodes: reverseStats(stored.balance.nodes),
    edges: reverseStats(stored.balance.edges), regions: stored.balance.regions.map(reverseStats) };
  return { ...stored, balance, i: first, j: second, state_a_id: report.states[first].state_id,
    state_b_id: report.states[second].state_id, global_delta: flip(stored.global_delta), selections,
    explanation: summary.join(' ') };
}

export const changeColor = (value) => value == null ? '#9ca3af' : value > 0 ? '#2166ac' : value < 0 ? '#b2182b' : '#a3a3a3';
export const symmetricLimit = (matrix) => matrix.reduce((max, row) => row.reduce((m, v) => v == null ? m : Math.max(m, Math.abs(v)), max), 1e-12);
export const coverageText = (observed, total) => total > 0 ? `${observed}/${total} (${Math.round(100 * observed / total)}%)` : 'Not scored';

export function endpointNames(report) {
  const metadata = report.metadata || {};
  const name = (side) => {
    const id = metadata[`model_${side}_id`] || metadata.axis?.[`model_${side}_id`];
    return metadata.models?.find((model) => model.model_id === id)?.name || id || `Model ${side.toUpperCase()}`;
  };
  return { a: name('a'), b: name('b') };
}

export function comparisonNames(report, pair) {
  return { ...endpointNames(report), first: report.states[pair.i].name, second: report.states[pair.j].name };
}

export function contributionMeaning(value, { first, second, a, b }, subject = 'This region') {
  if (value == null || !Number.isFinite(value)) return `${subject}: no supported comparison of ${second} against ${first}.`;
  if (value === 0) return `${subject} makes no score difference between ${second} and ${first}.`;
  const signed = `${value > 0 ? '+' : ''}${Number(value.toPrecision(4))}`;
  return `${subject} contributes ${signed} toward making ${second} more like ${value > 0 ? b : a}, relative to ${first}.`;
}

export function namedSummary(report, pair) {
  const names = comparisonNames(report, pair);
  const parts = [contributionMeaning(pair.global_delta, names, 'The whole-protein comparison')];
  const positive = pair.selections.find((row) => row.delta > 0);
  const negative = pair.selections.find((row) => row.delta < 0);
  if (positive) parts.push(contributionMeaning(positive.delta, names, positive.name));
  if (negative) parts.push(contributionMeaning(negative.delta, names, negative.name));
  parts.push(`This compares ${names.second} with ${names.first}; it does not classify either structure as absolutely like ${names.a} or ${names.b}, or as active/inactive.`);
  if (report.support_mode === 'raw') parts.push('Raw changes can also reflect differing structural coverage.');
  return parts.join(' ');
}

export function mappedIdentity(identity) {
  if (!identity?.actual_name || !identity?.target_identity) return 'Unknown / unavailable correspondence';
  return `${identity.actual_name} ${identity.target_identity}${identity.mutated ? ' · MUTATION' : identity.mutated === null ? ' · identity unknown' : ''}`;
}
