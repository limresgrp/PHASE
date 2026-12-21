import CommonSupportButton from '../components/common/CommonSupportButton';
import StateLabelPairSelector, { labelCohort } from '../components/system/StateLabelPairSelector';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AnalysisStateUpdates from '../components/common/AnalysisStateUpdates';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { CircleHelp, Download, Info, Plus, Trash2, X } from 'lucide-react';
import { downloadArchive, requestJSON } from '../api/client';
import { fetchSystem, fetchClusterAnalyses, deleteClusterAnalysis, fetchClusterUiSetups } from '../api/projects';
import { fetchJobStatus } from '../api/jobs';
import HelpDrawer from '../components/common/HelpDrawer';
import ExperimentalBenchmarkResults from '../components/visualization/ExperimentalBenchmarkResults';

const TYPE = 'experimental_structure_benchmark';
const input = 'rounded border border-gray-700 bg-gray-900 px-2 py-1 text-sm';
const panel = 'rounded-lg border border-gray-700 bg-gray-800 p-4';
const empty = { models: [], states: [], md_samples: [], label_schemes: [] };
const defaults = { state_ids: [], state_samples: {}, contrasts: [], state_label_pair: ['', ''], overlap_policy: 'error', state_subset: null, name: '', assign_missing: true,
  hotspots_mode: 'ensemble', top_k: 20, block_length: 50, bootstrap: 200, seed: 0,
  fingerprint_mode: 'standardized', distance: 'euclidean', positive_label: '', negative_label: '', best_oriented: false,
  bh: true, global_threshold: .15, local_threshold: '' };

function Overlay({ title, onClose, children }) {
  return <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"><section className={`${panel} max-h-[90vh] w-full max-w-4xl overflow-auto`}><div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{title}</h2><button aria-label={`Close ${title}`} onClick={onClose}><X /></button></div>{children}</section></div>;
}

export default function ExperimentalBenchmarkPage() {
  const { projectId, systemId, analysisId } = useParams();
  const location = useLocation(), navigate = useNavigate();
  const [system, setSystem] = useState(null);
  const [chosenCluster, setChosenCluster] = useState(new URLSearchParams(location.search).get('cluster_id') || '');
  const [context, setContext] = useState(empty), [analyses, setAnalyses] = useState([]);
  const [result, setResult] = useState(null), [info, setInfo] = useState(null);
  const [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const [help, setHelp] = useState(false), [modal, setModal] = useState(false);
  const [form, setForm] = useState(defaults);
  const [useLabels, setUseLabels] = useState(false);
  const [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [job, setJob] = useState(null), [status, setStatus] = useState(null);
  const [selections, setSelections] = useState([]), [selectionId, setSelectionId] = useState('');
  const [edgeMode, setEdgeMode] = useState('incident');
  const [termMode, setTermMode] = useState('both');
  const clusters = useMemo(() => (system?.metastable_clusters || []).filter((c) => c.path), [system]);
  const clusterId = chosenCluster || clusters[0]?.cluster_id || '';
  const page = `/projects/${encodeURIComponent(projectId)}/systems/${encodeURIComponent(systemId)}/experimental_benchmarks`;
  const api = `/projects/${encodeURIComponent(projectId)}/systems/${encodeURIComponent(systemId)}/experimental-benchmarks`;
  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const refresh = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    let active = true;
    fetchSystem(projectId, systemId).then((s) => { if (active) setSystem(s); }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [projectId, systemId]);
  useEffect(() => {
    if (!clusterId) return undefined;
    let active = true;
    Promise.all([requestJSON(`${api}/context?cluster_id=${encodeURIComponent(clusterId)}`), fetchClusterAnalyses(projectId, systemId, clusterId, { analysisType: TYPE })])
      .then(([choices, existing]) => { if (active) { setContext(choices); setAnalyses(existing.analyses || []); } })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, projectId, systemId, clusterId, revision]);
  useEffect(() => {
    setSelections([]); setSelectionId(''); setEdgeMode('incident'); setTermMode('both');
    if (!clusterId) return undefined;
    let active = true;
    fetchClusterUiSetups(projectId, systemId, clusterId, { setupType: 'residue_selection' })
      .then((value) => { if (active) setSelections(value.setups || []); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [projectId, systemId, clusterId]);
  useEffect(() => {
    setResult(null);
    if (!analysisId || !clusterId) return undefined;
    let active = true; setLoading(true); setError('');
    const query = new URLSearchParams({ cluster_id: clusterId });
    if (selectionId) { query.set('residue_selection_setup_id', selectionId); query.set('edge_mode', edgeMode); }
    if (termMode !== 'both') query.set('term_mode', termMode);
    requestJSON(`${api}/analyses/${encodeURIComponent(analysisId)}?${query}`)
      .then((value) => { if (active) setResult(value); }).catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, analysisId, clusterId, selectionId, edgeMode, termMode, revision]);
  useEffect(() => {
    if (!job) return undefined;
    let active = true, timer;
    const poll = async () => {
      try {
        const state = await fetchJobStatus(job); if (!active) return;
        setStatus(state);
        if (state.status === 'finished') {
          setJob(null); refresh();
          const id = state.result?.results?.analysis_id;
          if (id) navigate(`${page}/${id}?cluster_id=${encodeURIComponent(clusterId)}`);
          return;
        }
        if (['failed', 'canceled', 'stopped'].includes(state.status)) { setError(state.meta?.error || state.result?.error || state.meta?.status || 'Benchmark job failed.'); setJob(null); return; }
      } catch (e) { if (active) setError(e.message); }
      if (active) timer = setTimeout(poll, 2000);
    };
    poll(); return () => { active = false; clearTimeout(timer); };
  }, [job, page, clusterId, navigate, refresh]);
  const openNew = () => {
    setError(''); setUseLabels(false);
    setForm({ ...defaults,
      contrasts: context.models.length > 1 ? [{ model_a_id: context.models[0].model_id, model_b_id: context.models[1].model_id }] : [] });
    setModal(true);
  };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const params = { ...form, cluster_id: clusterId,
        state_ids: useLabels ? [] : form.state_ids, state_label_pair: useLabels ? form.state_label_pair : null,
        state_subset: useLabels ? form.state_subset : null,
        positive_label: useLabels ? form.positive_label || null : null, negative_label: useLabels ? form.negative_label || null : null,
        local_threshold: form.local_threshold === '' ? null : Number(form.local_threshold), name: form.name || null };
      const response = await requestJSON(`${api}/analyses`, { method: 'POST', body: params });
      setJob(response.job_id); setStatus(null); setModal(false);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const remove = async (analysis) => {
    if (!window.confirm(`Delete benchmark ${analysis.name}?`)) return;
    try { await deleteClusterAnalysis(projectId, systemId, clusterId, TYPE, analysis.analysis_id); if (analysis.analysis_id === analysisId) navigate(`${page}?cluster_id=${clusterId}`); refresh(); }
    catch (err) { setError(err.message); }
  };
  const download = async () => {
    setDownloading(true); setError('');
    try {
      await downloadArchive(`${api}/analyses/${encodeURIComponent(analysisId)}/download?cluster_id=${encodeURIComponent(clusterId)}`, `benchmark-${analysisId}.zip`);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  };
  const changeContrast = (index, key, value) => setForm((prev) => ({ ...prev, contrasts: prev.contrasts.map((c, i) => i === index ? { ...c, [key]: value } : c) }));
  const allCohort = labelCohort(context.states, form.state_label_pair, form.overlap_policy);
  const cohort = !useLabels ? { valid: true, states: context.states.filter((s) => form.state_ids.includes(s.state_id)) } : { ...allCohort, states: form.state_subset === null || form.state_subset === undefined ? allCohort.states : allCohort.states.filter((s) => form.state_subset.includes(s.state_id)) };
  const nonStatic = cohort.states.filter((s) => s.n_frames > 1);
  return <div className="space-y-4 p-4 text-gray-100">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-xl font-semibold">Experimental Structure Benchmark</h1><p className="text-sm text-gray-400">Compare supplied structures, models and user labels without inferred biological meaning.</p></div><div className="flex flex-wrap gap-2"><button className={input} onClick={() => setHelp(true)}><CircleHelp className="mr-1 inline h-4 w-4" />Help</button><button className="rounded bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-50" disabled={!clusterId || !!job} onClick={openNew}><Plus className="inline h-4 w-4" /> New benchmark</button></div></div>
    {error && <p role="alert" className="rounded border border-red-500 p-3 text-red-400">{error}</p>}
    {(job || status) && <section className={panel}><p>{status?.meta?.status || status?.status || 'Queued'} ({status?.meta?.progress || 0}%)</p><progress max="100" value={status?.meta?.progress || 0} className="w-full" /></section>}
    <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]"><aside className={`${panel} space-y-4`}><label className="block text-sm">Cluster<select className={`${input} mt-1 w-full`} value={clusterId} onChange={(e) => { setChosenCluster(e.target.value); navigate(`${page}?cluster_id=${e.target.value}`); }}><option value="">Choose cluster</option>{clusters.map((c) => <option key={c.cluster_id} value={c.cluster_id}>{c.name || c.cluster_id}</option>)}</select></label><h2 className="font-semibold">Benchmark results</h2>
      {analyses.map((a) => <div key={a.analysis_id} className={`rounded border p-2 ${analysisId === a.analysis_id ? 'border-cyan-500' : 'border-gray-700'}`}><button className="w-full break-words text-left text-sm" onClick={() => navigate(`${page}/${a.analysis_id}?cluster_id=${clusterId}`)}>{a.name}<span className="block text-xs text-gray-400">{a.state_ids?.length} structures · {a.parameters?.contrasts?.length} contrasts<br />{a.created_at?.slice(0, 10)}</span></button><div className="mt-2 flex justify-end gap-3"><button title="Benchmark metadata" onClick={() => setInfo(a)}><Info size={16} /></button><button title="Delete benchmark" onClick={() => remove(a)}><Trash2 size={16} /></button></div></div>)}
      {!!analyses.length && <AnalysisStateUpdates projectId={projectId} systemId={systemId} clusterId={clusterId} analyses={analyses} onUpdated={(metadata) => { refresh(); if (metadata?.analysis_id) navigate(`${page}/${metadata.analysis_id}?cluster_id=${encodeURIComponent(clusterId)}`); }} />}
      {!analyses.length && <p className="text-sm text-gray-400">No benchmark results yet.</p>}
    </aside><main className="min-w-0 space-y-4">
      {analysisId && <section className={`${panel} space-y-3`}>
        <h2 className="font-semibold">Residue scope</h2>
        <div className="flex flex-wrap gap-4"><label className="text-sm">Saved residue selection<select className={`${input} ml-2`} value={selectionId} onChange={(e) => setSelectionId(e.target.value)}><option value="">Whole protein</option>{selections.map((s) => <option key={s.setup_id} value={s.setup_id}>{s.name}</option>)}</select></label>
          <label className="text-sm">Energy terms<select className={`${input} ml-2`} value={termMode} onChange={(e) => setTermMode(e.target.value)}><option value="both">Nodes + edges</option><option value="nodes">Nodes only</option><option value="edges">Edges only</option></select></label>
          {selectionId && termMode !== 'nodes' && <label className="text-sm">Interactions<select className={`${input} ml-2`} value={edgeMode} onChange={(e) => setEdgeMode(e.target.value)}><option value="incident">Touching selected residues</option><option value="internal">Both residues selected</option></select></label>}
        </div>
        <p className="text-xs text-gray-400">Energies, ranks, statistics and fingerprint maps are recalculated using only the chosen region and energy terms, in the original zero-sum gauge. No fitting or assignment is rerun; the original benchmark stays unchanged. Each edge is counted once. Hotspot scores retain their original per-term definitions and are filtered to this scope.</p>
        {!selections.length && <p className="text-xs text-gray-400">Create a saved residue selection in the structure/selection workspace for this cluster.</p>}
      </section>}
      {loading && <p>Loading benchmark summaries...</p>}{result ? <><button type="button" disabled={downloading} onClick={download} className="inline-flex items-center gap-2 rounded bg-blue-700 px-3 py-2 text-sm text-white disabled:opacity-50"><Download size={16} /> {downloading ? 'Preparing download...' : 'Download CSV / JSON / NPZ bundle (original whole protein)'}</button>{result.projection && <button className={input} onClick={() => {
        const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
        const link = document.createElement('a'); link.href = url; link.download = `benchmark-${analysisId}-${selectionId || 'whole-protein'}-${edgeMode}-${termMode}.json`;
        document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 0);
      }}>Download filtered view (JSON)</button>}<CommonSupportButton projectId={projectId} systemId={systemId} clusterId={clusterId} analysisType={TYPE} analysisId={analysisId} /><ExperimentalBenchmarkResults key={`${analysisId}:${selectionId}:${edgeMode}:${termMode}`} result={result} system={system} /></> : !loading && <section className={panel}>Select an existing result or create a benchmark. Use PDB-only states with a single assigned categorical frame. Missing residues remain masked. State labels are managed on System → States.</section>}</main></div>
    <HelpDrawer open={help} onClose={() => setHelp(false)} title="Experimental Structure Benchmark" docPath="/docs/experimental_structure_benchmark.md" />
    {info && <Overlay title="Benchmark metadata" onClose={() => setInfo(null)}><pre className="whitespace-pre-wrap break-words text-xs">{JSON.stringify(info, null, 2)}</pre></Overlay>}
    {modal && <Overlay title="New Experimental Structure Benchmark" onClose={() => setModal(false)}><form onSubmit={submit} className="space-y-4">
      {error && <p role="alert" className="text-red-400">{error}</p>}
      <p className="text-sm text-gray-400">Scores are E_A − E_B in zero-sum gauge. Select static structures and model contrasts. Labels are optional annotations, not required for scores or ranks. Missing coordinates are masked; all comparisons use the same common-support definition.</p>
      <label className="block">Benchmark name<input className={`${input} w-full`} value={form.name} onChange={(e) => update('name', e.target.value)} placeholder="Experimental structure benchmark" /></label>
      <label className="block text-sm"><input type="checkbox" checked={useLabels} onChange={(e) => setUseLabels(e.target.checked)} /> Select structures by two labels (optional grouping and AUC)</label>
      {!useLabels && <section className="space-y-2"><h3 className="font-semibold">Choose structures independently of labels</h3><p className="text-xs text-gray-400">Each selected PDB is a separate point. Any number of labels, or no labels, is allowed. Common support is computed over your selected structures.</p><div className="flex gap-2"><button type="button" className={input} onClick={() => update('state_ids', context.states.filter((s) => s.n_frames === 1).map((s) => s.state_id))}>Select all static states</button><button type="button" className={input} onClick={() => update('state_ids', [])}>Clear</button></div><div className="max-h-56 overflow-auto">{context.states.map((s) => <label key={s.state_id} className="block text-sm"><input type="checkbox" aria-label={`Include ${s.name}`} disabled={s.n_frames !== 1} checked={form.state_ids.includes(s.state_id)} onChange={(e) => update('state_ids', e.target.checked ? [...form.state_ids, s.state_id] : form.state_ids.filter((id) => id !== s.state_id))} /> {s.name} {(s.labels || []).length > 0 && `— ${s.labels.join(', ')}`} {s.n_frames !== 1 && '(requires a single-frame state)'}</label>)}</div></section>}
      {useLabels && <>
      <StateLabelPairSelector states={context.states} catalog={context.label_catalog || []} pair={form.state_label_pair} onChange={(pair) => setForm((old) => ({ ...old, state_label_pair: pair, state_subset: null }))} overlapPolicy={form.overlap_policy} onOverlapChange={(v) => update('overlap_policy', v)} />
      <details><summary className="cursor-pointer text-sm">Advanced: restrict the analyzed cohort</summary><label className="block text-sm"><input type="checkbox" checked={form.state_subset !== null} onChange={(e) => update('state_subset', e.target.checked ? allCohort.states.map((s) => s.state_id) : null)} /> Choose a subset instead of all label members (common support is recomputed for this subset)</label>{form.state_subset !== null && <div className="max-h-48 overflow-auto">{allCohort.states.map((s) => <label className="block text-sm" key={s.state_id}><input type="checkbox" checked={form.state_subset.includes(s.state_id)} onChange={(e) => update('state_subset', e.target.checked ? [...form.state_subset, s.state_id] : form.state_subset.filter((id) => id !== s.state_id))} /> {s.name}</label>)}</div>}</details>
      </>}
      {!!nonStatic.length && <p role="alert">This benchmark requires single-frame structures. Matching trajectory states: {nonStatic.map((s) => s.name).join(', ')}. Use structure-specific labels; these states cannot be silently omitted.</p>}
      <h3 className="font-semibold">Selected structures and assignments</h3><div className="max-h-64 space-y-2 overflow-auto">{cohort.states.map((state) => <div className="flex flex-wrap items-center justify-between gap-2 text-sm" key={state.state_id}><span>{state.name} ({state.n_frames} frames; {(state.labels || []).join(', ')})</span>
        {state.assigned_samples.length > 1 && <select className={input} value={form.state_samples[state.state_id] || ''} onChange={(e) => update('state_samples', { ...form.state_samples, [state.state_id]: e.target.value })}><option value="">Choose one-frame assignment</option>{state.assigned_samples.map((s) => <option key={s.sample_id} value={s.sample_id}>{s.name}</option>)}</select>}
      </div>)}</div><label className="block text-xs"><input type="checkbox" checked={form.assign_missing} onChange={(e) => update('assign_missing', e.target.checked)} /> Assign missing single-frame descriptor-ready states automatically (one core)</label>
      <h3 className="font-semibold">Model contrasts</h3>{form.contrasts.map((contrast, i) => <section className="space-y-2 rounded border border-gray-700 p-3" key={i}><div className="flex flex-wrap items-center gap-2"><span>Axis {i + 1}</span>{['a', 'b'].map((side) => <label key={side}>Model {side.toUpperCase()} <select required className={input} value={contrast[`model_${side}_id`]} onChange={(e) => changeContrast(i, `model_${side}_id`, e.target.value)}>{context.models.map((m) => <option key={m.model_id} value={m.model_id}>{m.name}</option>)}</select></label>)}<button type="button" className={input} onClick={() => update('contrasts', form.contrasts.filter((_, index) => index !== i))}>Remove</button></div>
        {form.hotspots_mode === 'ensemble' && <div className="grid gap-3 md:grid-cols-2">{['a', 'b'].map((side) => <label className="block text-xs" key={side}>Endpoint {side.toUpperCase()} reference MD samples<select multiple size="4" className={`${input} w-full`} value={contrast[`reference_${side}`] || context.models.find((m) => m.model_id === contrast[`model_${side}_id`])?.suggested_references || []} onChange={(e) => changeContrast(i, `reference_${side}`, Array.from(e.target.selectedOptions, (o) => o.value))}>{context.md_samples.map((s) => <option key={s.sample_id} value={s.sample_id}>{s.name}</option>)}</select></label>)}</div>}
      </section>)}<button type="button" className={input} disabled={context.models.length < 2} onClick={() => update('contrasts', [...form.contrasts, { model_a_id: context.models[0].model_id, model_b_id: context.models[1].model_id }])}>Add contrast</button>
      <div className="grid gap-3 md:grid-cols-2"><label>Fingerprint mode<select className={`${input} w-full`} value={form.fingerprint_mode} onChange={(e) => update('fingerprint_mode', e.target.value)}><option value="standardized">Term-wise z-scored (default)</option><option value="raw">Raw contributions</option></select></label><label>PCoA / local distance<select className={`${input} w-full`} value={form.distance} onChange={(e) => update('distance', e.target.value)}><option value="euclidean">Standardized Euclidean</option><option value="correlation">Correlation distance</option></select></label>
        <label>Hotspots<select className={`${input} w-full`} value={form.hotspots_mode} onChange={(e) => update('hotspots_mode', e.target.value)}><option value="parameter">Parameter-only RMS contrasts</option><option value="ensemble">Ensemble-supported discrimination</option></select></label>
        {[['top_k', 'Hotspot top-k', 1], ['global_threshold', 'Global rank RMS threshold', 0], ['seed', 'Seed', 0], ...(form.hotspots_mode === 'ensemble' ? [['block_length', 'Bootstrap block length', 1], ['bootstrap', 'Bootstrap replicates (0 or ≥50)', 0]] : [])].map(([key, label, min]) => <label key={key}>{label}<input type="number" required step={key === 'global_threshold' ? '.01' : '1'} min={min} max={key === 'global_threshold' ? 1 : undefined} className={`${input} w-full`} value={form[key]} onChange={(e) => update(key, Number(e.target.value))} /></label>)}
        <label>Local distance threshold (blank = 75th percentile)<input type="number" min="0" step=".1" className={`${input} w-full`} value={form.local_threshold} onChange={(e) => update('local_threshold', e.target.value)} /></label>
        {useLabels && ['positive_label', 'negative_label'].map((key) => <label key={key}>AUC {key === 'positive_label' ? 'positive' : 'negative'} category<select className={`${input} w-full`} value={form[key]} onChange={(e) => update(key, e.target.value)}><option value="">No AUC</option>{form.state_label_pair.filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}</select></label>)}
      </div>{useLabels && <label className="block text-xs"><input type="checkbox" checked={form.best_oriented} onChange={(e) => update('best_oriented', e.target.checked)} /> Also report best-oriented AUC separately (preserve original AUC)</label>}<label className="block text-xs"><input type="checkbox" checked={form.bh} onChange={(e) => update('bh', e.target.checked)} /> Benjamini–Hochberg q for ordinal Spearman tests (raw/common families separately)</label>
      <p className="text-xs text-gray-400">Single PDB references cannot provide reliable bootstrap intervals. Label names have no software-inferred biological ordering or meaning. Constant/unsupported quantities remain unavailable.</p>
      <button disabled={busy || cohort.states.length < 2 || !form.contrasts.length || !cohort.valid || (useLabels && !form.state_label_pair.every((tag) => cohort.states.some((s) => s.labels.includes(tag)))) || !!nonStatic.length} className="rounded bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Submitting...' : 'Run benchmark'}</button>
    </form></Overlay>}
  </div>;
}
