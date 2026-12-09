import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Plus, CircleHelp } from 'lucide-react';
import { fetchSystem } from '../api/projects';
import { requestJSON } from '../api/client';
import { fetchJobStatus } from '../api/jobs';
import HelpDrawer from '../components/common/HelpDrawer';
import LabelCandidateSetup from '../components/comparative/LabelCandidateSetup';
import LabelCandidateResults from '../components/comparative/LabelCandidateResults';

export default function LabelCandidatePage() {
  const { projectId, systemId } = useParams();
  const [query, setQuery] = useSearchParams();
  const [system, setSystem] = useState(null), [cluster, setCluster] = useState(query.get('cluster_id') || '');
  const [context, setContext] = useState(null), [selected, setSelected] = useState(''), [report, setReport] = useState(null);
  const [comparisonId, setComparisonId] = useState(''), [activeTab, setActiveTab] = useState('Candidates');
  const [error, setError] = useState(''), [job, setJob] = useState(''), [status, setStatus] = useState(null);
  const [modal, setModal] = useState(false), [help, setHelp] = useState(false), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const base = `/projects/${encodeURIComponent(projectId)}/systems/${encodeURIComponent(systemId)}`;
  const endpoint = `${base}/label-candidates`;
  const entries = useMemo(() => (context?.analyses || []).flatMap((analysis) => (analysis.comparisons || []).map((comparison) => ({
    analysis, comparison, pairKey: JSON.stringify([comparison.target, comparison.reference]),
  }))), [context]);
  const pairs = [...new Map(entries.map((entry) => [entry.pairKey, entry.comparison])).entries()];
  const focused = entries.find((entry) => entry.analysis.analysis_id === selected && entry.comparison.comparison_id === comparisonId)
    || entries.find((entry) => entry.analysis.analysis_id === selected);
  const variants = entries.filter((entry) => entry.pairKey === focused?.pairKey);
  const choose = (entry) => { if (entry) { setSelected(entry.analysis.analysis_id); setComparisonId(entry.comparison.comparison_id); } };
  useEffect(() => { let active = true; fetchSystem(projectId, systemId).then((data) => { if (active) { setSystem(data); setCluster((old) => old || data.metastable_clusters?.find((c) => c.path)?.cluster_id || ''); } }).catch((e) => { if (active) setError(e.message); }); return () => { active = false; }; }, [projectId, systemId]);
  useEffect(() => {
    let active = true;
    if (!cluster) return undefined;
    requestJSON(`${endpoint}/context?${new URLSearchParams({ cluster_id: cluster })}`).then((data) => { if (active) { setContext(data); setSelected((old) => data.analyses.some((a) => a.analysis_id === old) ? old : data.analyses[0]?.analysis_id || ''); } }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [endpoint, cluster, revision]);
  useEffect(() => {
    let active = true; setReport(null);
    if (!cluster || !selected) return undefined;
    requestJSON(`${endpoint}/analyses/${selected}?${new URLSearchParams({ cluster_id: cluster })}`).then((data) => { if (active) setReport(data); }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [endpoint, cluster, selected]);
  useEffect(() => {
    if (!job) return undefined;
    let active = true, timer;
    const poll = async () => {
      try { const next = await fetchJobStatus(job); if (!active) return; setStatus(next);
        if (next.status === 'finished') { setJob(''); setSelected(next.result?.results?.analysis_id || ''); setComparisonId(''); setRevision((old) => old + 1); return; }
        if (['failed', 'stopped', 'canceled'].includes(next.status)) { setError(`${next.error || next.meta?.error || next.result?.error || `Candidate job ${next.status}; check the worker logs for details.`} (Job: ${job})`); setJob(''); return; }
      } catch (e) { if (active) setError(e.message); }
      if (active) timer = setTimeout(poll, 2000);
    }; poll(); return () => { active = false; clearTimeout(timer); };
  }, [job]);
  const submit = async (params) => { setBusy(true); setError(''); try { const response = await requestJSON(`${endpoint}/analyses`, { method: 'POST', body: { ...params, cluster_id: cluster } }); setJob(response.job_id); setModal(false); setStatus(null); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const remove = async (id) => { if (!window.confirm('Delete this candidate discovery result? Source analyses and labels remain unchanged.')) return; try { await requestJSON(`${endpoint}/analyses/${id}?${new URLSearchParams({ cluster_id: cluster })}`, { method: 'DELETE' }); setRevision((old) => old + 1); } catch (e) { setError(e.message); } };
  return <div className="space-y-4 p-4"><header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold">Label candidate discovery</h1><p className="text-sm">Explore label-associated residues and interactions.</p></div><div className="flex gap-2"><button className="rounded border border-gray-500 px-3 py-2" onClick={() => setHelp(true)}><CircleHelp className="mr-1 inline h-4 w-4" />Help</button><button className="rounded bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-50" disabled={!context || !!job} onClick={() => setModal(true)}><Plus className="mr-1 inline h-4 w-4" />New analysis</button></div></header>
    {error && <p role="alert" className="rounded border border-red-500 p-3">{error}</p>}
    {job && <section role="status"><p>{status?.meta?.status || 'Candidate discovery queued'} · {status?.meta?.progress || 0}%</p><progress className="w-full" max="100" value={status?.meta?.progress || 0} /></section>}
    <section className="flex flex-wrap items-end gap-4 rounded-xl border border-gray-500/40 p-3" aria-label="Browse all saved label comparisons">
      <label className="min-w-40 text-sm">Cluster<select className="block w-full rounded border border-gray-500 p-2" value={cluster} onChange={(e) => { setCluster(e.target.value); setContext(null); setSelected(''); setComparisonId(''); setQuery({ cluster_id: e.target.value }); }}><option value="">Choose cluster</option>{(system?.metastable_clusters || []).filter((c) => c.path).map((c) => <option key={c.cluster_id} value={c.cluster_id}>{c.name || c.cluster_id}</option>)}</select></label>
      <label className="min-w-60 flex-1 text-sm">Label comparison<select aria-label="Available label comparisons" className="block w-full rounded border border-gray-500 p-2" value={focused?.pairKey || ''} disabled={!entries.length} onChange={(e) => choose(entries.find((entry) => entry.pairKey === e.target.value))}><option value="" disabled>{context ? 'No saved comparisons' : 'Loading comparisons...'}</option>{pairs.map(([key, pair]) => <option key={key} value={key}>{pair.target} vs {pair.reference}</option>)}</select></label>
      {variants.length > 1 && <label className="min-w-60 flex-1 text-sm">Saved run<select aria-label="Saved run for label comparison" className="block w-full rounded border border-gray-500 p-2" value={JSON.stringify([selected, focused?.comparison.comparison_id])} onChange={(e) => { const [id, cid] = JSON.parse(e.target.value); choose(variants.find((entry) => entry.analysis.analysis_id === id && entry.comparison.comparison_id === cid)); }}>{variants.map(({ analysis, comparison }) => <option key={`${analysis.analysis_id}:${comparison.comparison_id}`} value={JSON.stringify([analysis.analysis_id, comparison.comparison_id])}>{analysis.name} · {analysis.state_ids.length} structures · {analysis.sources.length} axes · {analysis.created_at?.slice(0, 10)}</option>)}</select></label>}
      <span className="pb-2 text-xs opacity-75">{pairs.length} label comparisons · {context?.analyses.length || 0} saved runs</span>
    </section>
    <details className="rounded border border-gray-500/40 p-3"><summary className="cursor-pointer text-sm font-semibold">Manage saved runs &amp; source data</summary><div className="mt-3 space-y-2"><p className="text-xs">The browser groups matching label names; runs retain their own structures, axes, support and statistics. Nothing is pooled. Latest runs are used first; choose Saved run to inspect an older or alternative setup. Reversed label directions remain separate.</p>{context?.analyses.map((analysis) => <article key={analysis.analysis_id} className={`flex flex-wrap items-center justify-between gap-2 rounded border p-2 ${selected === analysis.analysis_id ? 'border-blue-500' : 'border-gray-500/40'}`}><div><button className="text-left font-medium" onClick={() => { setSelected(analysis.analysis_id); setComparisonId(''); }} title={analysis.name}>{analysis.name}</button><small className="block opacity-75">{analysis.state_ids.length} structures · {analysis.sources.length} axes · {analysis.comparisons?.map((c) => `${c.target} vs ${c.reference}`).join('; ')}</small></div><button className="rounded border border-red-500/50 px-3 py-1 text-sm text-red-500" onClick={() => remove(analysis.analysis_id)}>Delete</button></article>)}<div className="flex flex-wrap gap-4 pt-2 text-sm"><Link to={`${base}/experimental_benchmarks?cluster_id=${cluster}`}>Structure benchmark &amp; label schemes</Link><Link to={`${base}/sampling/comparative_report?cluster_id=${cluster}`}>Comparative report</Link></div></div></details>
    <main className="min-w-0">{report ? <LabelCandidateResults key={selected} report={report} endpoint={`${endpoint}/analyses/${selected}`} clusterId={cluster} projectId={projectId} systemId={systemId} system={system} comparisonId={focused?.comparison.comparison_id} onComparisonChange={setComparisonId} hideComparisonSelector activeTab={activeTab} onTabChange={setActiveTab} /> : <p className="p-4 text-sm">{selected ? 'Loading comparison...' : 'Create an analysis from an existing benchmark or comparative report to start exploring labels.'}</p>}</main>
    {modal && context && <LabelCandidateSetup context={context} endpoint={endpoint} schemeEndpoint={`${base}/experimental-benchmarks/label-schemes`} clusterId={cluster} onSubmit={submit} onClose={() => setModal(false)} busy={busy} />}
    <HelpDrawer open={help} onClose={() => setHelp(false)} title="Label candidate discovery" docPath="/docs/label_candidate_discovery.md" />
  </div>;
}
