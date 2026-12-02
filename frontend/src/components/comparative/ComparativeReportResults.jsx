import { useState } from 'react';
import ComparativeReportDrilldown from './ComparativeReportDrilldown';
import { StateSelectionComparison, GlobalComparison, SelectionComparison, number } from './ComparativeReportPlots';

export default function ComparativeReportResults({ report, endpoint, projectId, systemId, clusterId, system }) {
  const [pairIndex, setPairIndex] = useState(0), [page, setPage] = useState(0);
  const [regionId, setRegionId] = useState(report.selections[0]?.selection_id || '');
  const pair = report.pairs[pairIndex] || report.pairs[0];
  const choose = (i, j) => { const index = report.pairs.findIndex((p) => p.i === Math.min(i, j) && p.j === Math.max(i, j)); if (index >= 0) setPairIndex(index); };
  return <div className="space-y-6"><header className="space-y-2"><h2 className="text-xl font-semibold">{report.metadata.name}</h2><p>{report.states.map((s) => s.name).join(' · ')}</p><p>{report.selections.length} regions · common support: {report.common_nodes} nodes / {report.common_edges} edges</p>
    <p className="rounded border border-amber-500 p-3 text-sm">{report.caveat}</p><p className="text-sm">{report.orientation}. {report.edge_policy}.</p>
    <p className="font-semibold">Overlap: {report.overlap ? 'true — regions are not an exhaustive decomposition of the global score' : 'false'}. {report.share_label}.</p>
    {report.warnings.map((w) => <p key={w} className="text-sm text-amber-500">{w}</p>)}</header>
    {endpoint && <a className="inline-block rounded border border-blue-500 px-3 py-2 text-blue-500" href={`/api/v1${endpoint}/download?${new URLSearchParams({ cluster_id: clusterId })}`}>Download complete report (ZIP)</a>}
    <GlobalComparison report={report} onPair={choose} />
    <section className="space-y-2"><h2 className="font-semibold">Pair focus</h2>{report.states.length <= 20 ? <label>Comparison<select aria-label="Comparison" className="ml-2 rounded border border-gray-600 bg-gray-900 p-2" value={pairIndex} onChange={(e) => setPairIndex(Number(e.target.value))}>{report.pairs.map((p, i) => <option key={i} value={i}>{report.states[p.i].name} → {report.states[p.j].name}</option>)}</select></label> : <>
      <p className="text-sm">Use the global matrix or the two selectors instead of a long pair list.</p>
      <label>First state<select aria-label="First state" value={pair.i} onChange={(e) => choose(Number(e.target.value), pair.j)}>{report.states.map((s, i) => <option key={s.state_id} value={i} disabled={i === pair.j}>{s.name}</option>)}</select></label>
      <label>Second state<select aria-label="Second state" value={pair.j} onChange={(e) => choose(pair.i, Number(e.target.value))}>{report.states.map((s, i) => <option key={s.state_id} value={i} disabled={i === pair.i}>{s.name}</option>)}</select></label>
    </>}<p className="font-semibold">{report.states[pair.i].name} → {report.states[pair.j].name}</p></section>
    <SelectionComparison report={report} pair={pair} page={page} setPage={setPage} />
    <section><h2 className="font-semibold">Largest selected-region differences</h2><div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Region</th><th>Signed change</th><th>Magnitude</th><th>Share of absolute selected-set change</th></tr></thead><tbody>{pair.selections.map((s) => <tr key={s.selection_id}><td><button className="text-blue-500 underline" onClick={() => { setRegionId(s.selection_id); document.getElementById('comparative-drilldown')?.scrollIntoView?.({ behavior: 'smooth' }); }}>{s.name}</button></td><td>{number(s.delta)}</td><td>{number(s.absolute_change)}</td><td>{s.share_absolute_selected_change == null ? 'unavailable' : `${(s.share_absolute_selected_change * 100).toFixed(1)}%`}</td></tr>)}</tbody></table></div></section>
    {endpoint && <div id="comparative-drilldown"><ComparativeReportDrilldown endpoint={endpoint} report={report} pair={pair} regionId={regionId} onRegion={setRegionId} projectId={projectId} systemId={systemId} clusterId={clusterId} system={system} /></div>}
    <StateSelectionComparison report={report} />
    <section className="rounded border border-gray-600 p-4"><h2 className="font-semibold">Deterministic explanation</h2><p className="mt-2">{pair.explanation}</p></section>
    <section><h2 className="font-semibold">Coverage and overlap QC</h2><p className="text-sm">Below 80% observed coverage is flagged. The comparison always uses the same common support for all selected states.</p><div className="max-h-80 overflow-auto"><table className="w-full text-left text-xs"><thead><tr><th>State</th><th>Region</th><th>Nodes observed / total</th><th>Edges observed / total</th><th>Common nodes / edges</th><th>Warning</th></tr></thead><tbody>{report.coverage.map((r, i) => <tr key={i}><td>{report.states.find((s) => s.state_id === r.state_id)?.name}</td><td>{report.selections.find((s) => s.selection_id === r.selection_id)?.name || 'Whole protein'}</td><td>{r.observed_nodes}/{r.total_nodes}</td><td>{r.observed_edges}/{r.total_edges}</td><td>{r.common_nodes}/{r.common_edges}</td><td>{r.poor_support ? 'Poor support' : ''}</td></tr>)}</tbody></table></div>
      <details><summary>Resolved region terms and overlap</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify({ selections: report.selections.map(({ name, residue_keys, node_count, edge_count }) => ({ name, residue_keys, node_count, edge_count })), overlap: report.selection_overlap }, null, 2)}</pre></details></section>
  </div>;
}
