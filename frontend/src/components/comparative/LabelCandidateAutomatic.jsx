import { useEffect, useState } from 'react';
import { requestJSON } from '../../api/client';
import { ReportPlot, number } from './ComparativeReportPlots';
import LabelCandidateStructure from './LabelCandidateStructure';

const input = 'rounded border border-gray-500 p-2 text-sm';
export default function LabelCandidateAutomatic({ report, comparison, endpoint, clusterId, projectId, systemId, system }) {
  const [minimum, setMinimum] = useState(.5), [fraction, setFraction] = useState(1), [q, setQ] = useState(.05);
  const [stability, setStability] = useState(0), [loo, setLoo] = useState(0);
  const [kind, setKind] = useState(''), [selection, setSelection] = useState(''), [exclude, setExclude] = useState(false);
  const [exploratory, setExploratory] = useState(false), [view, setView] = useState('Ranking');
  const [data, setData] = useState(null), [error, setError] = useState(''), [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const query = new URLSearchParams({ cluster_id: clusterId, comparison_id: comparison.comparison_id,
    min_effect: minimum, min_recurrence: fraction, max_q: q, min_stability: stability, min_loo: loo,
    exclude_mutations: exclude, exploratory, ...(kind ? { term_type: kind } : {}), ...(selection ? { selection_id: selection } : {}) }).toString();
  useEffect(() => {
    let active = true; setLoading(true); setError(''); setPage(0);
    requestJSON(`${endpoint}/automatic?${query}`).then((result) => { if (active) { setData(result); setLoading(false); } })
      .catch((err) => { if (active) { setError(err.message); setLoading(false); } });
    return () => { active = false; };
  }, [endpoint, query]);
  const leaders = data?.terms.slice(0, 25) || [];
  const exportResult = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ ...data, source_analysis: report.metadata, comparison }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `automatic-candidates-${report.metadata.analysis_id}.json`;
    document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <section className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Automatic discrimination across saved axes</h3><p className="text-xs">Unsigned strength, not red/blue label preference. No refitting required.</p></div><div className="flex gap-2">{['Ranking', '3D'].map((name) => <button key={name} className={`${input} ${view === name ? 'bg-blue-700 text-white' : ''}`} onClick={() => setView(name)}>{name === '3D' ? 'Highlight in 3D' : name}</button>)}</div></header>
    <div className="flex flex-wrap gap-3 rounded border border-gray-500/40 p-3">
      <label className="text-sm">Minimum strength <input aria-label="Automatic minimum strength" className={`${input} w-20`} type="number" min="0" max="1" step=".05" value={minimum} onChange={(e) => setMinimum(Number(e.target.value))} /></label>
      <label className="text-sm">Fraction of strong axes <input aria-label="Automatic minimum axis recurrence" className={`${input} w-20`} type="number" min="0" max="1" step=".01" value={fraction} onChange={(e) => setFraction(Number(e.target.value))} /></label>
      <label className="text-sm">Maximum consensus q <input aria-label="Automatic maximum q" className={`${input} w-20`} type="number" min="0" max="1" step=".01" value={q} onChange={(e) => setQ(Number(e.target.value))} /></label>
      <label className="text-sm">Type <select className={input} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Nodes + edges</option><option value="node">Nodes</option><option value="edge">Edges</option></select></label>
      <details className="basis-full"><summary className="cursor-pointer text-sm">Optional recurrence checks, selections &amp; mutations</summary><div className="flex flex-wrap gap-3 pt-3"><label>Minimum stability on every axis <input className={`${input} w-20`} type="number" min="0" max="1" step=".1" value={stability} onChange={(e) => setStability(Number(e.target.value))} /></label><label>Minimum LOO recurrence on every axis <input className={`${input} w-20`} type="number" min="0" max="1" step=".1" value={loo} onChange={(e) => setLoo(Number(e.target.value))} /></label><label>Saved selection <select className={input} value={selection} onChange={(e) => setSelection(e.target.value)}><option value="">All residues</option>{report.selections.map((s) => <option key={s.selection_id} value={s.selection_id}>{s.name}</option>)}</select></label><label><input type="checkbox" checked={exclude} onChange={(e) => setExclude(e.target.checked)} /> Hide terms touching mutations (display only)</label></div><p className="text-xs">Zero disables an optional check; unavailable stability/LOO cannot pass a positive threshold. Selection and mutation filters never redefine the correction family.</p></details>
    </div>
    <label className="block text-sm"><input type="checkbox" checked={exploratory} onChange={(e) => setExploratory(e.target.checked)} /> Include strong exploratory candidates that do not pass every statistical/stability check</label>
    <details className="text-sm"><summary className="cursor-pointer">How automatic identification works</summary><div className="space-y-2 pt-2"><p>Strength is median |rank-biserial| across every axis in this saved run. The same term must reach the strength threshold on the requested fraction of axes. Signs may disagree; they are never averaged or interpreted as an overall label preference.</p><p>Statistical support uses the largest permutation p-value across axes, testing association on all saved axes. Benjamini–Yekutieli correction is applied separately to all node and all edge terms in this comparison, accommodating dependent tests. This is conservative. Missing axes or invalid tests cannot count as evidence; changing display thresholds does not shrink the correction family.</p><p>These are exploratory, observational associations conditional on the supplied labels, structures and chosen axes—not a universal property of a residue, independent replication, predictive accuracy, or causality. Related structures/constructs can confound results. A few structures may give no supported candidates.</p><p>Only compatible axes already present in this run are used. To add axes, create a multi-axis analysis on the same selected structures; unrelated saved runs/cohorts are not pooled. Optional stability and LOO requirements are descriptive sensitivity checks.</p></div></details>
    {error && <p role="alert">{error}</p>}
    {data && loading && <p role="status">Updating selection; the previous result remains visible until ready.</p>}
    {!data ? <p role="status">Identifying recurring label associations...</p> : <>
      <div className="grid gap-3 sm:grid-cols-3">{[[data.supported_count, 'supported candidates'], [data.strong_count, 'strong recurring terms'], [data.axes.length, 'saved axes']].map(([value, label]) => <div key={label} className="rounded-lg border border-gray-500/40 p-3"><strong className="text-2xl">{value}</strong><span className="ml-2 text-sm">{label}</span></div>)}</div>
      {data.single_axis && <p className="rounded border border-amber-500 p-2 text-sm">Only one saved axis is available: this is automatic single-axis identification, not cross-axis recurrence.</p>}
      {!data.supported_count && <p className="rounded border border-amber-500 p-3 text-sm">No candidates meet all criteria. {data.strong_count} terms meet effect/recurrence thresholds, but not every evidence requirement. Enable exploratory candidates to inspect those terms; they are not statistically supported discoveries.</p>}
      {exploratory && <p className="text-sm text-amber-500">Exploratory overlay enabled: not every displayed term passes all evidence checks. Read its status and consensus q.</p>}
      <button className={input} disabled={loading || !!error} onClick={exportResult}>Download automatic selection (JSON)</button>
      {view === '3D' ? <LabelCandidateStructure report={report} comparison={comparison} endpoint={endpoint} query="" axis="" automatic providedNetwork={data} projectId={projectId} systemId={systemId} clusterId={clusterId} system={system} /> : <>
        {!!leaders.length && <ReportPlot title="Cross-axis discrimination fingerprint" data={[{ type: 'heatmap', x: data.axes.map((a) => a.name), y: leaders.map((r) => r.canonical_identity), z: leaders.map((r) => r.axis_effects.map((a) => a.effect == null ? null : Math.abs(a.effect))), text: leaders.map((r) => r.axis_effects.map((a) => `${r.canonical_identity}<br>Signed rank-biserial: ${a.effect ?? 'unavailable'}<br>Consensus q: ${r.consensus_q}<br>${r.status}`)), zmin: 0, zmax: 1, colorscale: [[0, '#f0f0f0'], [1, '#0c7063']], hoverongaps: false, hovertemplate: '%{text}<br>Axis: %{x}<extra></extra>', colorbar: { title: { text: '|rank-biserial|' }, thickness: 12 } }]} layout={{ height: Math.max(300, 110 + leaders.length * 20), margin: { l: 170, r: 35, t: 45, b: 85 }, yaxis: { autorange: 'reversed' } }} explanation="First 25 selected terms. Dark teal means stronger discrimination, regardless of sign. Only selected terms are shown; different axes are correlated, not independent replications." />}
        <div className="max-h-96 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Term</th><th>Type</th><th>Strength</th><th>Strong axes</th><th>Consensus BY q</th><th>Min stability</th><th>Min LOO</th><th>Status</th></tr></thead><tbody>{data.terms.slice(page * 50, (page + 1) * 50).map((row) => <tr key={row.term_id}><td>{row.canonical_identity}{row.mutation_states.length > 0 && <span className="ml-1 text-amber-500" title="Sequence mismatch in at least one analysis structure">Mutation</span>}</td><td>{row.term_type}</td><td>{number(row.discrimination_score)}</td><td>{row.supporting_axes}/{row.total_axes}</td><td>{number(row.consensus_q)}</td><td>{number(row.minimum_stability)}</td><td>{number(row.minimum_loo)}</td><td>{row.status}</td></tr>)}</tbody></table></div>
        {data.total > 50 && <div className="flex gap-3"><button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1}</span><button disabled={(page + 1) * 50 >= data.total} onClick={() => setPage(page + 1)}>Next</button></div>}
      </>}
    </>}
  </section>;
}
