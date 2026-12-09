import { labelsText, plotText } from '../../utils/stateLabels';
import { useState } from 'react';
import Plot from 'react-plotly.js';
import { changeColor, symmetricLimit, endpointNames, comparisonNames, contributionMeaning } from './comparativeDisplay';

export const number = (v) => v == null || !Number.isFinite(Number(v)) ? 'unavailable' : Number(v).toFixed(5);
const base = { paper_bgcolor: '#ffffff', plot_bgcolor: '#ffffff', font: { color: '#243447', size: 11 }, autosize: true, height: 330,
  margin: { l: 85, r: 30, t: 48, b: 65 }, hoverlabel: { bgcolor: '#ffffff', font: { color: '#243447' } } };
const axis = { automargin: true, zerolinecolor: '#64748b', gridcolor: '#e8edf2', linecolor: '#cbd5e1' };

export function ReportPlot({ title, data, layout = {}, onClick, explanation }) {
  return <figure className="min-w-0 overflow-hidden rounded-lg border border-gray-500/30 bg-white p-2">
    <Plot data={data} layout={{ ...base, ...layout, title: { text: title, font: { size: 13 } },
      xaxis: { ...axis, ...layout.xaxis }, yaxis: { ...axis, ...layout.yaxis } }} config={{ responsive: true, displaylogo: false }} useResizeHandler style={{ width: '100%' }} onClick={onClick} />
    {explanation && <figcaption className="px-3 pb-2 text-xs leading-relaxed text-slate-600">{explanation}</figcaption>}
  </figure>;
}

export function StateSelectionComparison({ report }) {
  const [page, setPage] = useState(0);
  const maximum = symmetricLimit(report.selection_scores || []);
  const { a, b } = endpointNames(report);
  const start = page * 40, states = report.states.slice(start, start + 40);
  return <section className="space-y-2"><h2 className="font-semibold">Regional score in each structure</h2>
    <p className="text-sm">Read one row per structure and one column per region. Unlike the difference plots, each cell is a single structure's regional score S = E({a}) − E({b}). Blue means S &gt; 0; red means S &lt; 0, not an absolute biological classification. Region sizes affect magnitude. {report.support_mode === 'raw' && 'Raw supports differ per state: check coverage.'}</p>
    {report.states.length > 40 && <div><button disabled={!page} onClick={() => setPage(page - 1)}>Previous states</button><span className="mx-3">State page {page + 1}</span><button disabled={start + 40 >= report.states.length} onClick={() => setPage(page + 1)}>Next states</button></div>}
    <ReportPlot title="Regional scores — one structure per row" data={[{ type: 'heatmap',
      x: report.selections.map((_, i) => i), y: states.map((_, i) => start + i),
      z: states.map((_, i) => report.selections.map((s, j) => report.selection_scores?.[start + i]?.[j] ?? null)),
      colorscale: 'RdBu', zmid: 0, zmin: -maximum, zmax: maximum, hoverongaps: false, colorbar: { title: { text: 'Score S' }, thickness: 12 },
      text: states.map((state) => report.selections.map((s) => `${plotText(state.name)} · ${plotText(s.name)}<br>All state labels: ${plotText(labelsText(state.labels))}`)),
      hovertemplate: `%{text}<br>Regional score S = E(${a}) − E(${b}): %{z:.5f}<br>Single-structure score, not a pairwise change<extra></extra>` }]} layout={{ height: Math.min(620, Math.max(270, states.length * 20 + 100)),
        xaxis: { title: 'Selected region', tickvals: report.selections.map((_, i) => i), ticktext: report.selections.map((s) => s.name) },
        yaxis: { title: 'State', tickvals: states.map((_, i) => start + i), ticktext: states.map((s) => s.name), autorange: 'reversed' } }}
      explanation="All pages share one scale. Blank = no supported score, not zero. Overlapping regions must not be added together." />
  </section>;
}

export function GlobalComparison({ report, onPair }) {
  const names = report.states.map((s) => s.name), indices = report.states.map((_, i) => i);
  const maximum = symmetricLimit(report.global_delta);
  const { a, b } = endpointNames(report);
  const ticks = indices.filter((i) => i % Math.max(1, Math.ceil(indices.length / 15)) === 0);
  return <section className="space-y-3"><h2 className="font-semibold">Whole-protein overview</h2>
    <div className="grid min-w-0 gap-3 xl:grid-cols-2">
      <ReportPlot title="Whole-protein score for each structure" data={[{ type: 'scatter', mode: 'markers', x: indices, y: report.global_scores,
        marker: { color: '#176b9b', size: 9, line: { color: '#ffffff', width: 1 } },
        customdata: names.map((name, i) => [name, report.global_ranks[i], plotText(labelsText(report.states[i].labels))]),
        hovertemplate: `%{customdata[0]}<br>All state labels: %{customdata[2]}<br>Score S = E(${a}) − E(${b}): %{y:.5f}<br>Within-set rank: %{customdata[1]:.3f}<extra></extra>` }]} layout={{ xaxis: { title: 'Structure', tickvals: ticks, ticktext: ticks.map((i) => names[i]), tickangle: -40 }, yaxis: { title: 'Model-pair score S' } }}
        explanation={`Scores use E(${a}) − E(${b}). Higher points shift toward ${b} relative to lower-scoring structures. Rank is the structure's relative position within this report, not an activation probability. The vertical axis shows score, not rank.`} />
      <ReportPlot title="Pairwise score change — column minus row" data={[{ type: 'heatmap', x: indices, y: indices, z: report.global_delta, colorscale: 'RdBu', zmid: 0, zmin: -maximum, zmax: maximum,
        hoverongaps: false, colorbar: { title: { text: '2nd − 1st' }, thickness: 12 },
        customdata: names.map((source, i) => names.map((destination, j) => [source, destination, report.global_scores[i], report.global_scores[j], plotText(labelsText(report.states[i].labels)), plotText(labelsText(report.states[j].labels))])),
        text: names.map((source, i) => names.map((destination, j) => contributionMeaning(report.global_delta[i][j], { first: source, second: destination, a, b }, 'The whole-protein comparison'))),
        hovertemplate: 'First (row): %{customdata[0]}<br>All labels (first): %{customdata[4]}<br>Second (column): %{customdata[1]}<br>All labels (second): %{customdata[5]}<br>First score: %{customdata[2]:.5f}<br>Second score: %{customdata[3]:.5f}<br>Second − first: %{z:.5f}<br>%{text}<br>Click to compare in this order<extra></extra>' }]} onClick={(event) => { const p = event.points?.[0]; if (p && p.x !== p.y) onPair(Number(p.y), Number(p.x)); }}
        layout={{ xaxis: { title: 'Second structure (column)', tickvals: ticks, ticktext: ticks.map((i) => names[i]), tickangle: -40 }, yaxis: { title: 'First structure (row)', tickvals: ticks, ticktext: ticks.map((i) => names[i]), autorange: 'reversed' } }}
        explanation="Pick a row first, then a column. Blue means the column structure has a higher score than the row structure. Click a cell to focus that ordered comparison; the opposite cell reverses its sign." />
    </div>
    <details><summary className="cursor-pointer text-sm">Exact scores and within-set ranks</summary><div className="max-h-60 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Structure</th><th>All state labels</th><th>Score S</th><th title="Average-tie percentile among finite scores in this report. 0 = lowest, 1 = highest; not a probability.">Within-set rank [0,1]</th></tr></thead><tbody>{report.states.map((s, i) => <tr key={s.state_id}><td>{s.name}</td><td>{labelsText(s.labels)}</td><td>{number(report.global_scores[i])}</td><td>{number(report.global_ranks[i])}</td></tr>)}</tbody></table></div></details>
  </section>;
}

export function SelectionComparison({ report, pair, page, setPage }) {
  const [overviewOpen, setOverviewOpen] = useState(false);
  const start = page * 60, pairs = report.pairs.slice(start, start + 60), selected = report.selections;
  const first = report.states[pair.i].name, second = report.states[pair.j].name;
  const names = comparisonNames(report, pair);
  const hint = `Blue / positive regions make ${second} more like ${names.b}, relative to ${first}. Red / negative regions make ${second} more like ${names.a}, relative to ${first}. These are relative contributions, not absolute endpoint labels.`;
  const maximum = report.pairs.reduce((max, p) => p.selections.reduce((m, s) => s.delta == null ? m : Math.max(m, Math.abs(s.delta)), max), 1e-12);
  const regions = pair.selections.slice(0, 20);
  return <section className="space-y-3"><h2 className="font-semibold">Where do the two structures differ?</h2>
    <p className="text-sm">{hint} For the focused comparison: <strong>{second} − {first}</strong>. Hover a bar for its region and exact change.</p>
    <div className="grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <ReportPlot title="Whole-protein change" data={[{ type: 'bar', x: ['Second − first'], y: [pair.global_delta], marker: { color: changeColor(pair.global_delta) },
        text: [contributionMeaning(pair.global_delta, names, 'The whole-protein comparison')], customdata: [[first, second, plotText(labelsText(report.states[pair.i].labels)), plotText(labelsText(report.states[pair.j].labels))]], hovertemplate: 'First: %{customdata[0]}<br>All labels (first): %{customdata[2]}<br>Second: %{customdata[1]}<br>All labels (second): %{customdata[3]}<br>Whole-protein change: %{y:.5f}<br>%{text}<extra></extra>' }]} layout={{ height: 240, yaxis: { title: 'Score change' } }} explanation={contributionMeaning(pair.global_delta, names, 'The whole-protein comparison')} />
      <ReportPlot title="Regions with the largest changes" data={[{ type: 'bar', orientation: 'h', y: regions.map((s) => s.name), x: regions.map((s) => s.delta), marker: { color: regions.map((s) => changeColor(s.delta)) },
        text: regions.map((row) => `${contributionMeaning(row.delta, names, row.name)}<br>All labels (${plotText(first)}): ${plotText(labelsText(report.states[pair.i].labels))}<br>All labels (${plotText(second)}): ${plotText(labelsText(report.states[pair.j].labels))}`), hovertemplate: `%{y}<br>Score(${second}) − score(${first}) = %{x:.5f}<br>%{text}<extra></extra>` }]} layout={{ height: Math.min(520, Math.max(240, regions.length * 21 + 100)), yaxis: { autorange: 'reversed' }, xaxis: { title: 'Regional change: second − first' } }} explanation={`Top ${regions.length} regions, ranked by absolute change. Regional changes can cancel; overlapping regions are not additive.`} />
    </div>
    <div><button type="button" aria-expanded={overviewOpen} className="rounded border border-gray-500/40 px-3 py-2 text-sm font-semibold" onClick={() => setOverviewOpen((open) => !open)}>Compare regional changes across all structure pairs</button>{overviewOpen && <div className="mt-2 space-y-2">
      <p className="my-2 text-sm">Each column fixes its own first → second order, printed below it; this overview does not reverse when you swap the focused comparison. Blue shifts the column’s second structure toward {names.b}, relative to that column’s first structure; red shifts it toward {names.a}. Hover for the names and interpretation for that exact pair.</p>
      {report.pairs.length > 60 && <div><button disabled={!page} onClick={() => setPage(page - 1)}>Previous pairs</button><span className="mx-3">Pair heatmap page {page + 1}</span><button disabled={start + 60 >= report.pairs.length} onClick={() => setPage(page + 1)}>Next pairs</button></div>}
      <ReportPlot title="Regional changes across ordered pairs" data={[{ type: 'heatmap', x: pairs.map((p, i) => start + i), y: selected.map((s) => s.name),
        z: selected.map((s) => pairs.map((p) => p.selections.find((r) => r.selection_id === s.selection_id)?.delta ?? null)), colorscale: 'RdBu', zmid: 0, zmin: -maximum, zmax: maximum, hoverongaps: false,
        customdata: selected.map((s) => pairs.map((p) => [report.states[p.i].name, report.states[p.j].name, s.name, plotText(labelsText(report.states[p.i].labels)), plotText(labelsText(report.states[p.j].labels))])),
        text: selected.map((region) => pairs.map((p) => contributionMeaning(p.selections.find((s) => s.selection_id === region.selection_id)?.delta, comparisonNames(report, p), region.name))),
        hovertemplate: 'Region: %{customdata[2]}<br>First: %{customdata[0]}<br>All labels (first): %{customdata[3]}<br>Second: %{customdata[1]}<br>All labels (second): %{customdata[4]}<br>Second − first: %{z:.5f}<br>%{text}<extra></extra>', colorbar: { title: { text: '2nd − 1st' }, thickness: 12 } }]} layout={{ height: Math.min(540, Math.max(280, selected.length * 22 + 120)), xaxis: { title: 'First → second (per column)', tickvals: pairs.map((_, i) => start + i), ticktext: pairs.map((p) => `${report.states[p.i].name} → ${report.states[p.j].name}`), tickangle: -40 }, yaxis: { title: 'Region' } }} explanation="One fixed scale across all pair pages. White/near-white = little change; blank = unavailable. Regions can share terms, so do not add rows together." />
    </div>}</div>
  </section>;
}
