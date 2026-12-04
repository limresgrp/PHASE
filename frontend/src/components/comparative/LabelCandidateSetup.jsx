import { useEffect, useMemo, useState } from 'react';
import { requestJSON } from '../../api/client';

const input = 'w-full rounded border border-gray-500 p-2 text-sm';
export default function LabelCandidateSetup({ context, endpoint, schemeEndpoint, clusterId, onSubmit, onClose, busy }) {
  const [sources, setSources] = useState([]), [states, setStates] = useState([]), [labels, setLabels] = useState({});
  const [schemes, setSchemes] = useState(context.label_schemes), [scheme, setScheme] = useState('');
  const [target, setTarget] = useState(''), [reference, setReference] = useState(''), [comparisonMode, setComparisonMode] = useState('single');
  const [permutations, setPermutations] = useState(5000), [stability, setStability] = useState(200), [seed, setSeed] = useState(0);
  const [minCoverage, setMinCoverage] = useState(.8), [moduleDistance, setModuleDistance] = useState(.4);
  const [termMode, setTermMode] = useState('both'), [supportMode, setSupportMode] = useState('common_support');
  const [contexts, setContexts] = useState({}), [groups, setGroups] = useState({}), [restricted, setRestricted] = useState(false);
  const [predictive, setPredictive] = useState(true), [preview, setPreview] = useState(null), [error, setError] = useState('');
  const [annotationText, setAnnotationText] = useState('[]');
  const [schemeName, setSchemeName] = useState('Candidate labels'), [notice, setNotice] = useState('');
  const selectedSources = useMemo(() => sources.map((i) => context.sources[i]), [sources, context.sources]);
  const available = useMemo(() => context.states.filter((state) => selectedSources.length && selectedSources.every((source) => source.state_ids.includes(state.state_id))), [context.states, selectedSources]);
  const counts = states.reduce((result, state) => { if (labels[state]) result[labels[state]] = (result[labels[state]] || 0) + 1; return result; }, {});
  const categories = Object.keys(counts).sort();
  const sourceConfig = useMemo(() => selectedSources.map(({ analysis_type, analysis_id, axis_index }) => ({ analysis_type, analysis_id, axis_index })), [selectedSources]);
  useEffect(() => { const ids = new Set(available.map((state) => state.state_id)); setStates((old) => old.filter((id) => ids.has(id))); }, [available]);
  const params = () => ({ sources: sourceConfig, state_ids: states, ...(scheme ? { scheme_id: scheme } : { labels: Object.fromEntries(states.map((sid) => [sid, labels[sid]])) }),
    target, reference: reference || null, comparison_mode: comparisonMode, term_mode: termMode, support_mode: supportMode,
    annotations: JSON.parse(annotationText), permutations, stability_repeats: stability, seed, predictive, min_coverage: minCoverage, module_distance: moduleDistance,
    contexts: Object.values(contexts).some(Boolean) ? contexts : null,
    cv_groups: Object.values(groups).some(Boolean) ? groups : null, restrict_permutations: restricted });
  useEffect(() => {
    let active = true; setPreview(null);
    if (!sourceConfig.length || states.length < 6) return undefined;
    const timer = setTimeout(() => requestJSON(`${endpoint}/preview`, { method: 'POST', body: { cluster_id: clusterId, sources: sourceConfig, state_ids: states, term_mode: termMode, support_mode: supportMode } })
      .then((result) => { if (active) { setPreview(result); setError(''); } }).catch((e) => { if (active) setError(e.message); }), 350);
    return () => { active = false; clearTimeout(timer); };
  }, [sourceConfig, states, termMode, supportMode, endpoint, clusterId]);
  const loadScheme = (id) => {
    setScheme(id);
    const saved = schemes.find((s) => s.scheme_id === id);
    if (saved) { setLabels(saved.labels); setTarget(saved.categories[0] || ''); setReference(saved.categories[1] || ''); }
  };
  const saveScheme = async () => {
    try {
      const saved = await requestJSON(schemeEndpoint, { method: 'POST', body: { name: schemeName, kind: 'categorical', categories, labels: Object.fromEntries(states.filter((sid) => labels[sid]).map((sid) => [sid, labels[sid]])) } });
      setSchemes((old) => [...old, saved]); setScheme(saved.scheme_id); setNotice('Label scheme saved for reuse.'); setError('');
    } catch (e) { setError(e.message); }
  };
  const targetCount = counts[target] || 0, referenceCount = reference ? counts[reference] || 0 : states.length - targetCount;
  const eligibleMode = comparisonMode === 'single' || (comparisonMode === 'one_vs_rest' ? categories.some((label) => counts[label] >= 4 && states.length - counts[label] >= 4) : categories.filter((label) => counts[label] >= 3).length >= 2);
  const valid = eligibleMode && states.length >= 6 && states.every((sid) => labels[sid]) && categories.length >= 2 && sourceConfig.length &&
    (comparisonMode !== 'single' || (targetCount >= 3 && referenceCount >= 3 && target !== reference));
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"><form role="dialog" aria-modal="true" aria-label="New label candidate discovery" className="max-h-[90vh] w-full max-w-6xl space-y-4 overflow-auto rounded-xl border border-gray-500 bg-gray-800 p-5" onSubmit={(event) => { event.preventDefault(); try { onSubmit(params()); } catch (e) { setError(`Invalid advanced annotation JSON: ${e.message}`); } }}>
    <header className="flex justify-between"><h2 className="text-xl font-semibold">New label candidate discovery</h2><button type="button" onClick={onClose}>Close</button></header>
    <p>Read saved zero-sum PHASE contributions. No model refitting or energy recomputation. Labels are user-supplied hypotheses, not biological ground truth.</p>
    <fieldset><legend className="font-semibold">Persisted PHASE axes</legend><div className="max-h-48 overflow-auto space-y-2">{context.sources.map((source, i) => <label key={`${source.analysis_id}-${source.axis_index}`} className="block"><input type="checkbox" checked={sources.includes(i)} onChange={(e) => setSources((old) => e.target.checked ? [...old, i] : old.filter((v) => v !== i))} /> {source.name} <small>({source.state_ids.length} structures)</small></label>)}</div><p className="text-xs">Select each model pair once. Every selected structure must be present on every axis. Reverse duplicates are rejected.</p></fieldset>
    {!context.sources.length && <p>Create an experimental benchmark or comparative report first.</p>}
    <label>Label scheme<select className={input} value={scheme} onChange={(e) => loadScheme(e.target.value)}><option value="">Custom labels below</option>{schemes.map((s) => <option key={s.scheme_id} value={s.scheme_id}>{s.name} (revision {s.revision})</option>)}</select></label>
    <div className="flex gap-2"><button type="button" className="rounded border p-2" onClick={() => setStates(available.filter((state) => labels[state.state_id]).map((state) => state.state_id))}>Select all labelled compatible structures</button><button type="button" className="rounded border p-2" onClick={() => setStates([])}>Clear states</button></div>
    <div className="max-h-64 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Use structure</th><th>Label</th><th>Matched context (optional)</th><th>Independent CV group (optional)</th></tr></thead><tbody>{available.map((state) => <tr key={state.state_id}><td><label><input type="checkbox" checked={states.includes(state.state_id)} onChange={(e) => setStates((old) => e.target.checked ? [...old, state.state_id] : old.filter((id) => id !== state.state_id))} /> {state.name}</label></td><td><input aria-label={`Label ${state.name}`} className={input} value={labels[state.state_id] || ''} onChange={(e) => { setScheme(''); setLabels({ ...labels, [state.state_id]: e.target.value }); }} /></td><td><input aria-label={`Context ${state.name}`} className={input} value={contexts[state.state_id] || ''} onChange={(e) => setContexts({ ...contexts, [state.state_id]: e.target.value })} /></td><td><input aria-label={`CV group ${state.name}`} className={input} value={groups[state.state_id] || ''} onChange={(e) => setGroups({ ...groups, [state.state_id]: e.target.value })} /></td></tr>)}</tbody></table></div>
    <p className="text-xs">Contexts check whether directions recur within matched subsets. For held-out validation, give related structures (same ligand/construct) the same CV group. If any grouping is provided, fill it for every selected structure. Otherwise independence is assumed, not established.</p>
    <button type="button" className="rounded border p-2 text-sm" onClick={() => setGroups({ ...contexts })}>Use matched contexts as validation groups</button>
    <div className="flex flex-wrap gap-2"><input aria-label="New label scheme name" className="rounded border p-2" value={schemeName} onChange={(e) => setSchemeName(e.target.value)} /><button type="button" className="rounded border p-2" disabled={categories.length < 2} onClick={saveScheme}>Save labels as reusable scheme</button></div>{notice && <p role="status">{notice}</p>}
    <div className="grid gap-3 md:grid-cols-3"><label>Comparisons<select className={input} value={comparisonMode} onChange={(e) => setComparisonMode(e.target.value)}><option value="single">Target vs reference / rest</option><option value="one_vs_rest">Every eligible label vs rest (≥4/group)</option><option value="pairwise">All eligible label pairs (≥3/group)</option></select></label><label>Target label<select className={input} value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Choose target</option>{categories.map((c) => <option key={c}>{c}</option>)}</select></label><label>Reference label<select className={input} value={reference} onChange={(e) => setReference(e.target.value)}><option value="">All other labels</option>{categories.map((c) => <option key={c}>{c}</option>)}</select></label></div>
    <details><summary className="cursor-pointer font-semibold">Advanced statistics and context controls</summary><div className="grid gap-3 py-3 md:grid-cols-3">
      <label>Support<select className={input} value={supportMode} onChange={(e) => setSupportMode(e.target.value)}><option value="common_support">Frozen common support</option><option value="raw">Raw (incomplete terms descriptive only)</option></select></label>
      <label>Terms<select className={input} value={termMode} onChange={(e) => setTermMode(e.target.value)}><option value="both">Nodes + edges</option><option value="nodes">Nodes only</option><option value="edges">Edges only</option></select></label>
      <label>Permutation budget<input className={input} type="number" min="1" max="100000" value={permutations} onChange={(e) => setPermutations(Number(e.target.value))} /></label>
      <label>Descriptive stability repeats (0 disables)<input className={input} type="number" min="0" max="1000" value={stability} onChange={(e) => setStability(Number(e.target.value))} /></label>
      <label>Minimum observed fraction<input className={input} type="number" min="0" max="1" step=".05" value={minCoverage} onChange={(e) => setMinCoverage(Number(e.target.value))} /></label><label>Module correlation-distance threshold<input className={input} type="number" min="0" max="2" step=".05" value={moduleDistance} onChange={(e) => setModuleDistance(Number(e.target.value))} /></label>
      <label>Seed<input className={input} type="number" min="0" value={seed} onChange={(e) => setSeed(Number(e.target.value))} /></label>
      <label><input type="checkbox" checked={restricted} onChange={(e) => setRestricted(e.target.checked)} /> Permute only within matched contexts</label>
      <label><input type="checkbox" checked={predictive} onChange={(e) => setPredictive(e.target.checked)} /> Held-out fixed-k candidate/removal checks if eligible</label>
    </div><label className="block">Optional user literature annotations (JSON)<textarea className={input} value={annotationText} onChange={(e) => setAnnotationText(e.target.value)} /></label><p className="text-xs">Example: <code>{'["residue_key", "motif", "source", "url"]'}</code> fields in each JSON object (e.g. residue_key = res_84). Use exact canonical keys, never guess UniProt offsets. Annotations are user-authored, not verified biological claims.</p><p className="text-xs">Stability uses fixed elastic-net C=1, ratio=0.5; it is descriptive, not tuned CV accuracy. Held-out checks require ≥5 structures and independent groups per label. Identical labels inside every context prevent informative restricted permutations. Mutations stay included and annotated.</p></details>
    <section className="rounded border border-blue-500 p-3"><p>{states.length} structures · labels: {Object.entries(counts).map(([label, n]) => `${label}: ${n}`).join(' · ')}</p>{preview && <p>{preview.n_features} features ({preview.nodes} node / {preview.edges} edge features across axes); {preview.complete_features} complete features.</p>}<p className="text-amber-500">p ≫ n: hypothesis-generating associations. Small cohorts may have no attainable FDR-significant result.</p></section>
    {error && <p role="alert">{error}</p>}
    <button className="rounded bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={!valid || busy}>{busy ? 'Submitting...' : 'Run discovery'}</button>
  </form></div>;
}
