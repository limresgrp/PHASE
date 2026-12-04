import { useEffect, useMemo, useState } from 'react';

import { requestJSON } from '../../api/client';

const input = 'rounded border border-gray-600 bg-gray-900 p-2 text-sm';

export default function ComparativeReportSetup({ context, onSubmit, onClose, busy, previewEndpoint, clusterId }) {
  const [states, setStates] = useState([]), [selections, setSelections] = useState([]);
  const [a, setA] = useState(context.models[0]?.model_id || ''), [b, setB] = useState(context.models[1]?.model_id || '');
  const [search, setSearch] = useState(''), [filter, setFilter] = useState('all'), [sort, setSort] = useState('name');
  const [termMode, setTermMode] = useState('both'), [supportMode, setSupportMode] = useState('common_support');
  const [preview, setPreview] = useState(null), [previewError, setPreviewError] = useState('');
  useEffect(() => {
    let active = true; setPreview(null); setPreviewError('');
    if (!previewEndpoint || states.length < 2 || !a || !b || a === b) return undefined;
    const timer = setTimeout(() => requestJSON(previewEndpoint, { method: 'POST', body: { cluster_id: clusterId, state_ids: states, axis: { model_a_id: a, model_b_id: b }, term_mode: termMode } })
      .then((value) => { if (active) setPreview(value); }).catch((e) => { if (active) setPreviewError(e.message); }), 300);
    return () => { active = false; clearTimeout(timer); };
  }, [previewEndpoint, clusterId, states, a, b, termMode]);
  const rows = useMemo(() => context.states.filter((s) =>
    `${s.name} ${s.pdb} ${s.description} ${JSON.stringify(s.metadata)}`.toLowerCase().includes(search.toLowerCase()) &&
    (filter !== 'ready' || (s.n_frames === 1 && s.mapping_ready)))
    .sort((x, y) => sort === 'coverage' ? (y.coverage || 0) - (x.coverage || 0) : x.name.localeCompare(y.name)), [context.states, search, filter, sort]);
  const modelAName = context.models.find((model) => model.model_id === a)?.name || a;
  const modelBName = context.models.find((model) => model.model_id === b)?.name || b;
  const toggle = (setter, id, checked) => setter((values) => checked ? [...values, id] : values.filter((v) => v !== id));
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"><form role="dialog" aria-modal="true" aria-label="New comparative report" className="max-h-[90vh] w-full max-w-5xl space-y-4 overflow-auto rounded-lg border border-gray-600 bg-gray-800 p-5" onSubmit={(e) => { e.preventDefault(); onSubmit({ state_ids: states, selection_ids: selections, axis: { model_a_id: a, model_b_id: b }, support_mode: supportMode, term_mode: termMode }); }}>
    <div className="flex justify-between"><h2 className="font-semibold">New Comparative Structural Report</h2><button type="button" onClick={onClose}>Close</button></div>
    <p className="text-sm">Compare mapped PDB-only states on one model contrast with explicit scoring support. Missing assignments run in the same job; cached decompositions are reused.</p>
    <div className="flex flex-wrap gap-3"><label>Model A<select className={`${input} ml-2`} value={a} onChange={(e) => setA(e.target.value)}>{context.models.map((m) => <option key={m.model_id} value={m.model_id}>{m.name}</option>)}</select></label><label>Model B<select className={`${input} ml-2`} value={b} onChange={(e) => setB(e.target.value)}>{context.models.map((m) => <option key={m.model_id} value={m.model_id}>{m.name}</option>)}</select></label></div>
    <p className="text-xs">Score = E({modelAName}) − E({modelBName}). Positive regional differences point the compared structure toward {modelBName}, relative to the subtracted structure; negative differences point it toward {modelAName}. Neither direction is an activation label.</p>
    <div className="flex flex-wrap gap-2"><input className={input} aria-label="Search states" placeholder="Search name, PDB or metadata" value={search} onChange={(e) => setSearch(e.target.value)} /><select aria-label="State filter" className={input} value={filter} onChange={(e) => setFilter(e.target.value)}><option value="all">All states</option><option value="ready">Mapped single-frame states</option></select><select aria-label="Sort states" className={input} value={sort} onChange={(e) => setSort(e.target.value)}><option value="name">Name</option><option value="coverage">Coverage</option></select><button className={input} type="button" onClick={() => setStates((old) => [...new Set([...old, ...rows.filter((s) => s.n_frames === 1 && s.mapping_ready).map((s) => s.state_id)])])}>Select all visible eligible states</button><button className={input} type="button" onClick={() => setStates([])}>Clear states</button></div>
    <div className="max-h-72 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Selected</th><th>State / PDB</th><th>Description / metadata</th><th>Mapping coverage</th></tr></thead><tbody>{rows.map((s) => <tr key={s.state_id} className="border-t border-gray-600"><td><input aria-label={`State ${s.name}`} type="checkbox" checked={states.includes(s.state_id)} disabled={s.n_frames !== 1 || !s.mapping_ready} onChange={(e) => toggle(setStates, s.state_id, e.target.checked)} /></td><td className="p-2">{s.name}<small className="block">{s.pdb}</small>{(!s.mapping_ready || s.n_frames !== 1) && <small className="block text-amber-500">Needs single-frame descriptors and structural mapping.</small>}</td><td>{s.description}<details><summary>Metadata</summary><pre className="max-w-xs whitespace-pre-wrap text-xs">{JSON.stringify(s.metadata, null, 2)}</pre></details></td><td>{s.coverage == null ? 'Unknown' : `${(100 * s.coverage).toFixed(1)}%`}</td></tr>)}</tbody></table></div>
    <fieldset className="space-y-2"><legend className="font-semibold">Saved residue selections</legend><p className="text-xs">Create or combine OR-block selections in Structures &amp; selections. Incident edges can overlap even when residue sets are disjoint.</p><div className="grid max-h-48 gap-2 overflow-auto md:grid-cols-3">{context.selections.map((s) => <label key={s.selection_id}><input type="checkbox" checked={selections.includes(s.selection_id)} onChange={(e) => toggle(setSelections, s.selection_id, e.target.checked)} /> {s.name} <small>({s.residue_indices.length} nodes)</small></label>)}</div>{!context.selections.length && <p>No compatible saved selections. Create one first.</p>}</fieldset>
    <fieldset className="space-y-2"><legend className="font-semibold">Score support</legend>
      <label className="block"><input type="radio" name="support" value="common_support" checked={supportMode === 'common_support'} onChange={() => setSupportMode('common_support')} /> Common support (recommended)</label>
      <label className="block"><input type="radio" name="support" value="raw" checked={supportMode === 'raw'} onChange={() => setSupportMode('raw')} /> Raw support</label>
      <p className="text-sm">{supportMode === 'common_support' ? 'Only terms observed in every selected state are scored. Support is fixed over the full state set, not the displayed pair. Adding a state can reduce support.' : 'Each state uses its own observed terms. Coverage can differ between states. These are not coverage-corrected full-structure energies.'}</p>
    </fieldset>
    <label>Scored terms <select aria-label="Scored terms" className={input} value={termMode} onChange={(e) => setTermMode(e.target.value)}><option value="both">Nodes + edges</option><option value="nodes">Nodes only</option><option value="edges">Edges only</option></select></label>
    {states.length >= 2 && previewEndpoint && <section aria-label="Common support preview" className="rounded border border-gray-600 p-3"><h3 className="font-semibold">Common support preview</h3>{preview ? <><p>{preview.common_nodes} / {preview.total_nodes} nodes; {preview.common_edges} / {preview.total_edges} edges; {preview.common_nodes + preview.common_edges} total terms</p><p className="text-xs">{preview.message}</p></> : <p>{previewError || 'Loading support preview...'}</p>}</section>}
    <p role="status">{states.length} states · {states.length * (states.length - 1) / 2} unique comparisons · {selections.length} regions</p>
    <button className="rounded bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={busy || states.length < 2 || !selections.length || !a || !b || a === b}>{busy ? 'Submitting...' : 'Build report'}</button>
  </form></div>;
}
