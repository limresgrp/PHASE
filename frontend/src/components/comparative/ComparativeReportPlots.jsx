import { useState } from 'react';
import Plot from 'react-plotly.js';

export const number = (v) => v == null || !Number.isFinite(Number(v)) ? 'unavailable' : Number(v).toFixed(5);
const base = { paper_bgcolor: '#ffffff', plot_bgcolor: '#ffffff', font: { color: '#243447' }, autosize: true, height: 430,
  margin: { l: 115, r: 35, t: 60, b: 110 }, hoverlabel: { bgcolor: '#ffffff', font: { color: '#243447' } } };

export function ReportPlot({ title, data, layout = {}, onClick }) {
  return <Plot data={data} layout={{ ...base, title: { text: title }, ...layout }} config={{ responsive: true, displaylogo: false }} useResizeHandler style={{ width: '100%' }} onClick={onClick} />;
}

export function StateSelectionComparison({ report }) {
  const [page, setPage] = useState(0);
  const maximum = (report.selection_scores || []).reduce((max, row) => row.reduce((m, value) => value == null ? m : Math.max(m, Math.abs(value)), max), 1e-12);
  const start = page * 40;
  const states = report.states.slice(start, start + 40);
  return <section className="space-y-3"><h2 className="font-semibold">State × region fingerprints</h2>
    <p className="text-sm">Absolute regional E(A) − E(B) on the report's fixed scoring support, not pairwise changes. {report.support_mode === 'raw' && 'Raw supports differ per state: inspect coverage before comparing.'} Region size affects magnitude; overlapping regions are not additive. Blank cells have no supported terms.</p>
    {report.states.length > 40 && <div><button disabled={!page} onClick={() => setPage(page - 1)}>Previous states</button><span className="mx-3">State page {page + 1}</span><button disabled={start + 40 >= report.states.length} onClick={() => setPage(page + 1)}>Next states</button></div>}
    <ReportPlot title="State × region: absolute regional model-pair scores" data={[{ type: 'heatmap',
      x: report.selections.map((_, i) => i), y: states.map((_, i) => start + i),
      z: states.map((_, i) => report.selections.map((s, j) => report.selection_scores?.[start + i]?.[j] ?? null)),
      colorscale: 'RdBu', zmid: 0, zmin: -maximum,
      zmax: maximum,
      hoverongaps: false, colorbar: { title: 'Regional score' },
      text: states.map((state) => report.selections.map((s) => `${state.name} · ${s.name}`)), hovertemplate: '%{text}<br>E(A) − E(B): %{z}<extra></extra>' }]} layout={{ height: Math.max(380, states.length * 25),
        xaxis: { title: 'Selected region', tickvals: report.selections.map((_, i) => i), ticktext: report.selections.map((s) => s.name) },
        yaxis: { title: 'State', tickvals: states.map((_, i) => start + i), ticktext: states.map((s) => s.name), autorange: 'reversed' } }} />
  </section>;
}

export function GlobalComparison({ report, onPair }) {
  const names = report.states.map((s) => s.name);
  const indices = report.states.map((_, i) => i);
  return <section className="space-y-3"><h2 className="font-semibold">Global comparison ({report.support_mode === 'raw' ? 'raw observed support' : 'all-state common support'})</h2>
    <ReportPlot title="Model-pair scores (not biological-state probabilities)" data={[{ type: 'scatter', mode: 'markers', x: names, y: report.global_scores, marker: { color: '#176b9b', size: 11 } }]} layout={{ yaxis: { title: 'E(model A) − E(model B)' } }} />
    <div className="max-h-60 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>State</th><th>Score</th><th>Within-selected-set rank [0,1]</th></tr></thead><tbody>{report.states.map((s, i) => <tr key={s.state_id}><td>{s.name}</td><td>{number(report.global_scores[i])}</td><td>{number(report.global_ranks[i])}</td></tr>)}</tbody></table></div>
    <ReportPlot title="Global differences: column destination − row source" data={[{ type: 'heatmap', x: indices, y: indices, z: report.global_delta, colorscale: 'RdBu', zmid: 0, colorbar: { title: 'Score change' }, text: names.map((source) => names.map((destination) => `${source} → ${destination}`)), hovertemplate: '%{text}<br>Score change: %{z}<extra></extra>' }]} onClick={(event) => { const p = event.points?.[0]; if (p && p.x !== p.y) onPair(Number(p.y), Number(p.x)); }} layout={{ xaxis: { title: 'Destination state', tickvals: indices, ticktext: names }, yaxis: { title: 'Source state', tickvals: indices, ticktext: names, autorange: 'reversed' } }} />
  </section>;
}

export function SelectionComparison({ report, pair, page, setPage }) {
  const start = page * 60, pairs = report.pairs.slice(start, start + 60);
  const selected = report.selections;
  return <section className="space-y-3"><h2 className="font-semibold">What changes between states?</h2>
    {report.pairs.length > 60 && <div><button disabled={!page} onClick={() => setPage(page - 1)}>Previous pairs</button><span className="mx-3">Pair heatmap page {page + 1}</span><button disabled={start + 60 >= report.pairs.length} onClick={() => setPage(page + 1)}>Next pairs</button></div>}
    <ReportPlot title="Selected-region changes (overlapping regions are not additive)" data={[{ type: 'heatmap', x: pairs.map((p) => `${report.states[p.i].name} → ${report.states[p.j].name}`), y: selected.map((s) => s.name),
      z: selected.map((s) => pairs.map((p) => p.selections.find((r) => r.selection_id === s.selection_id)?.delta ?? null)), colorscale: 'RdBu', zmid: 0, colorbar: { title: 'Score change' } }]} layout={{ height: Math.max(380, selected.length * 24), xaxis: { title: 'Source → destination' }, yaxis: { title: 'Selected region' } }} />
    <ReportPlot title="Global change for the selected pair" data={[{ type: 'bar', x: ['Whole protein'], y: [pair.global_delta], marker: { color: pair.global_delta >= 0 ? '#2166ac' : '#b2182b' } }]} layout={{ height: 260, yaxis: { title: 'Destination − source' } }} />
    <ReportPlot title="Regions ranked by absolute score change" data={[{ type: 'bar', orientation: 'h', y: pair.selections.slice(0, 30).map((s) => s.name), x: pair.selections.slice(0, 30).map((s) => s.delta), marker: { color: pair.selections.slice(0, 30).map((s) => s.delta >= 0 ? '#2166ac' : '#b2182b') } }]} layout={{ yaxis: { autorange: 'reversed' }, xaxis: { title: 'Signed selected-region change' } }} />
  </section>;
}
