import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { requestJSON } from '../../api/client';
import { number, ReportPlot } from './ComparativeReportPlots';

const Structure = lazy(() => import('../visualization/HotspotStructure'));
const describe = (row) => `${row.label}: destination - source = ${number(row.effect)} (E(A) - E(B))`;
const direction = (value) => value == null ? 'Unavailable: not supported on both sides' : value > 0 ? 'Toward B' : value < 0 ? 'Toward A' : 'No change';

export default function ComparativeReportDrilldown({ endpoint, clusterId, projectId, systemId, system, report, pair, regionId, onRegion }) {
  const [detail, setDetail] = useState(null), [error, setError] = useState('');
  const [top, setTop] = useState(30), [minimum, setMinimum] = useState(0), [mode, setMode] = useState('both');
  const [show3D, setShow3D] = useState(false), [focus, setFocus] = useState('');
  const source = report.states[pair.i], destination = report.states[pair.j];
  const query = new URLSearchParams({ cluster_id: clusterId, state_a_id: source.state_id, state_b_id: destination.state_id, selection_id: regionId }).toString();
  useEffect(() => {
    let active = true; setDetail(null); setError(''); setFocus('');
    requestJSON(`${endpoint}/drilldown?${query}`).then((result) => { if (active) setDetail(result); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [endpoint, query]);
  const visible = useMemo(() => {
    const select = (rows) => (rows || []).filter((r) => (r.included ?? r.common_support) && r.delta != null && Math.abs(r.delta) >= minimum)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, top)
      .map((row) => ({ ...row, effect: row.delta, color: -row.delta }));
    return { nodes: mode === 'edges' ? [] : select(detail?.nodes), edges: mode === 'nodes' ? [] : select(detail?.interactions) };
  }, [detail, top, minimum, mode]);
  const maximum = [...visible.nodes, ...visible.edges].reduce((max, r) => Math.max(max, Math.abs(r.delta)), 0) || 1;
  const rowsTable = (title, rows, all) => <section className="space-y-2"><h3 className="font-semibold">{title}</h3>
    <p className="text-xs">Showing {rows.length} of {all.length} region terms. {all.filter((r) => !(r.included ?? r.common_support)).length} unavailable for paired local differences.</p>
    <div className="max-h-80 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Identity</th><th>Source term</th><th>Destination term</th><th>Change</th><th>Direction</th></tr></thead><tbody>{rows.map((r) => <tr key={r.index}><td><button className="text-blue-500 underline" onClick={() => setFocus(r.key || r.keys[0])}>{r.label}</button></td><td>{number(r.source)}</td><td>{number(r.destination)}</td><td>{number(r.delta)}</td><td>{direction(r.delta)}</td></tr>)}</tbody></table></div>
  </section>;
  return <section className="space-y-4 rounded border border-gray-600 p-4"><h2 className="text-lg font-semibold">Residue and interaction drill-down</h2>
    <label>Region <select aria-label="Drill-down region" value={regionId} onChange={(e) => onRegion(e.target.value)}>{report.selections.map((s) => <option key={s.selection_id} value={s.selection_id}>{s.name}</option>)}</select></label>
    <p>{source.name} -> {destination.name}. Changes are destination - source. Negative: toward A (red); positive: toward B (blue).</p>
    <p className="text-sm">{report.support_mode === 'raw' ? 'Raw totals use each structure\'s own observed terms. Paired local differences require both values; unmatched observations are accounted for separately below.' : 'Only original all-state common-support terms contribute.'} Incident edges are included once, even if their other endpoint is outside the region. Display filters do not change totals.</p>
    <a className="inline-block rounded border border-blue-500 px-3 py-2 text-blue-500" href={`/api/v1${endpoint}/download?${query}`}>Download report + focused residue/edge CSVs</a>
    {error && <p role="alert">{error}</p>}{!detail && !error && <p role="status">Loading stored decomposition...</p>}
    {detail && <><p className="font-semibold">Full region change: {number(detail.selection_delta)}; nodes {number(detail.node_delta)}; edges {number(detail.edge_delta)} <span className="text-xs font-normal">(unavailable components have no supported terms)</span></p>
      {detail.support_mode === 'raw' && <p className="rounded border border-amber-500 p-3">Paired local change: {number(detail.paired_delta)}. Source-only observed total: {number(detail.source_only_total)}; destination-only observed total: {number(detail.destination_only_total)}; unmatched-coverage change: {number(detail.unmatched_delta)}. The latter is included in raw totals but is not an observed local energy difference.</p>}
      <div className="flex flex-wrap gap-4"><label>Display <select aria-label="Term view" value={mode} onChange={(e) => setMode(e.target.value)}><option value="both">Nodes + edges</option><option value="nodes">Nodes only</option><option value="edges">Edges only</option></select></label>
        <label>Top terms per type <input className="w-20" aria-label="Top terms per type" type="number" min="1" max="500" value={top} onChange={(e) => setTop(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} /></label>
        <label>Minimum absolute change <input className="w-24" aria-label="Minimum absolute change" type="number" min="0" step="0.1" value={minimum} onChange={(e) => setMinimum(Math.max(0, Number(e.target.value) || 0))} /></label></div>
      <ReportPlot title="Local contributions: destination - source" data={[{ type: 'bar', orientation: 'h', y: [...visible.nodes, ...visible.edges].map((r) => r.label), x: [...visible.nodes, ...visible.edges].map((r) => r.delta), marker: { color: [...visible.nodes, ...visible.edges].map((r) => r.delta >= 0 ? '#2166ac' : '#b2182b') } }]} layout={{ yaxis: { autorange: 'reversed' }, xaxis: { title: 'Signed model-score change' }, height: Math.min(1200, Math.max(360, (visible.nodes.length + visible.edges.length) * 22)) }} />
      {mode !== 'edges' && rowsTable('Residue contributions', visible.nodes, detail.nodes)}
      {mode !== 'nodes' && rowsTable('Interaction contributions', visible.edges, detail.interactions)}
      <details><summary>Excluded terms / missingness</summary><p>These terms have no paired local difference. In raw mode, one-sided observations still contribute to the corresponding state total. Zero observed energy and missing energy are distinct.</p><div className="max-h-48 overflow-auto">{[...detail.nodes, ...detail.interactions].filter((r) => !(r.included ?? r.common_support)).map((r, i) => <p key={i}>{r.label}: source {number(r.source)}; destination {number(r.destination)}; {direction(null)}</p>)}</div></details>
      <button className="rounded border border-blue-500 px-3 py-2" onClick={() => setShow3D((v) => !v)}>{show3D ? 'Hide 3D view' : 'Open 3D view'}</button>
      {show3D && <Suspense fallback={<p>Loading structure viewer...</p>}><Structure projectId={projectId} systemId={systemId} clusterId={clusterId} system={system} data={detail} nodes={visible.nodes} edges={visible.edges} signed maximum={maximum} focusKey={focus} title="Regional model-score changes in 3D" legend={`Destination - source: red = change toward A; blue = change toward B. Color saturates at |change| = ${number(maximum)}. This is a difference, not absolute endpoint affinity.`} formatRow={describe} /></Suspense>}
    </>}
  </section>;
}
