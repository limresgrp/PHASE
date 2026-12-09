import { labelsText, plotText } from './stateLabels';
export const benchmarkNumber = (value) => value === null || value === undefined ? NaN : Number(value);

export function axisPairs(count) {
  const result = [];
  for (let i = 0; i < count; i += 1) for (let j = i + 1; j < count; j += 1) result.push([i, j]);
  return result;
}

const palette = ['#2563eb', '#e76f51', '#16a085', '#a855a1', '#d4a017', '#6b7280', '#d63384', '#4f46e5'];
export const benchmarkSymbols = ['circle', 'square', 'diamond', 'triangle-up', 'triangle-down', 'cross', 'x', 'star', 'hexagon', 'pentagon'];

export function benchmarkStateLabel(state, options = {}) {
  const labels = [...(state.labels || [])].sort((a, b) => a.localeCompare(b));
  if (!labels.length) return (options.hiddenLabels || []).includes(null) ? undefined : null;
  const visible = labels.filter((label) => !(options.hiddenLabels || []).includes(label));
  // Undefined means hidden, distinct from genuinely unlabelled structures (null).
  return (options.labelOrder || []).find((label) => visible.includes(label)) ?? visible[0];
}

export function benchmarkLabelStyle(index) {
  // Continue with golden-angle hues when the fixed categorical palette runs out.
  const hue = (index * 137.508) % 360;
  const channel = (offset) => {
    const k = (offset + hue / 30) % 12;
    return Math.round(255 * (.48 - .32 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return { color: palette[index] || `#${channel(0)}${channel(8)}${channel(4)}`, symbol: benchmarkSymbols[index % benchmarkSymbols.length] };
}

export function benchmarkDisplayLabels(result, order = []) {
  const labels = [...new Set(result.states.flatMap((state) => state.labels?.length ? state.labels : [null]))];
  const sorted = labels.filter((label) => label !== null).sort((a, b) => a.localeCompare(b)).concat(labels.includes(null) ? [null] : []);
  return [...new Set([...order.filter((label) => labels.includes(label)), ...sorted])];
}

export function benchmarkTraces(result, xAxis, yAxis, variant = 'common', options = {}) {
  if (!result) return [];
  const defaults = options.byStateLabel ? benchmarkDisplayLabels(result) : [];
  const categories = options.byStateLabel ? benchmarkDisplayLabels(result, options.labelOrder).filter((label) => !(options.hiddenLabels || []).includes(label)) : [...result.label_scheme.categories];
  if (!options.byStateLabel && result.scores.some((s) => !s.label)) categories.push(null);
  return categories.map((category, i) => {
    const style = { ...benchmarkLabelStyle(options.byStateLabel ? defaults.indexOf(category) : i), ...(category === null ? { color: '#6b7280' } : {}), ...options.styles?.[JSON.stringify(category)] };
    const points = result.states.map((state) => {
      const x = result.scores.find((s) => s.state_id === state.state_id && s.axis === xAxis);
      const y = result.scores.find((s) => s.state_id === state.state_id && s.axis === yAxis);
      return { state, x, y };
    }).filter(({ state, x, y }) => x && y && (options.byStateLabel ? benchmarkStateLabel(state, options) : x.label) === category && Number.isFinite(benchmarkNumber(x[`${variant}_rank`])) && Number.isFinite(benchmarkNumber(y[`${variant}_rank`])));
    return { type: 'scatter', mode: 'markers', name: category || (!options.byStateLabel && result.label_scheme.source === 'state_annotations' ? 'Selected structures' : 'Unlabelled'),
      x: points.map((p) => p.x[`${variant}_rank`]), y: points.map((p) => p.y[`${variant}_rank`]),
      customdata: points.map(({ state, x, y }) => [state.name, category || 'Unlabelled', x.raw_score, x.common_score, x.raw_rank, x.common_rank, x.observed_nodes, x.observed_edges, y.raw_score, y.common_score, y.raw_rank, y.common_rank, y.observed_nodes, y.observed_edges, state.state_id, plotText(labelsText(state.labels))]),
      marker: { ...style, size: 12, line: { color: '#ffffff', width: 1 } },
      hovertemplate: `<b>%{customdata[0]}</b> (%{customdata[14]})<br>${options.byStateLabel ? 'Display label' : 'Analysis group'}: %{customdata[1]}<br>All state labels: %{customdata[15]}<br>X raw/common: %{customdata[2]:.4f} / %{customdata[3]:.4f}<br>X ranks raw/common: %{customdata[4]:.3f} / %{customdata[5]:.3f}<br>X observed nodes/edges: %{customdata[6]} / %{customdata[7]}<br>Y raw/common: %{customdata[8]:.4f} / %{customdata[9]:.4f}<br>Y ranks raw/common: %{customdata[10]:.3f} / %{customdata[11]:.3f}<br>Y observed nodes/edges: %{customdata[12]} / %{customdata[13]}<extra></extra>`,
    };
  }).filter((trace) => trace.x.length);
}

export function discordancePairs(result, globalThreshold, localThreshold) {
  return (result?.discordance || []).filter((p) => Number.isFinite(benchmarkNumber(p.global_rank_difference))
    && Number.isFinite(benchmarkNumber(p.local_distance)) && p.global_rank_difference <= globalThreshold && p.local_distance >= localThreshold)
    .sort((a, b) => b.local_distance - a.local_distance);
}
