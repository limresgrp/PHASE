import { useEffect, useState } from 'react';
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
  const [error, setError] = useState(''), [job, setJob] = useState(''), [status, setStatus] = useState(null);
  const [modal, setModal] = useState(false), [help, setHelp] = useState(false), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const base = `/projects/${encodeURIComponent(projectId)}/systems/${encodeURIComponent(systemId)}`;
  const endpoint = `${base}/label-candidates`;
  useEffect(() => { let active = true; fetchSystem(projectId, systemId).then((data) => { if (active) { setSystem(data); setCluster((old) => old || data.metastable_clusters?.find((c) => c.path)?.cluster_id || ''); } }).catch((e) => { if (active) setError(e.message); }); return () => { active = false; }; }, [projectId, systemId]);
  useEffect(() => {
    let active = true; setContext(null);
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
        if (next.status === 'finished') { setJob(''); setSelected(next.result?.results?.analysis_id || ''); setRevision((old) => old + 1); return; }
        if (['failed', 'stopped', 'canceled'].includes(next.status)) { setError(`${next.error || next.meta?.error || next.result?.error || `Candidate job ${next.status}; check the worker logs for details.`} (Job: ${job})`); setJob(''); return; }
      } catch (e) { if (active) setError(e.message); }
      if (active) timer = setTimeout(poll, 2000);
    }; poll(); return () => { active = false; clearTimeout(timer); };
  }, [job]);
  const submit = async (params) => { setBusy(true); setError(''); try { const response = await requestJSON(`${endpoint}/analyses`, { method: 'POST', body: { ...params, cluster_id: cluster } }); setJob(response.job_id); setModal(false); setStatus(null); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const remove = async (id) => { if (!window.confirm('Delete this candidate discovery result? Source analyses and labels remain unchanged.')) return; try { await requestJSON(`${endpoint}/analyses/${id}?${new URLSearchParams({ cluster_id: cluster })}`, { method: 'DELETE' }); setRevision((old) => old + 1); } catch (e) { setError(e.message); } };
  return <div className="space-y-4 p-4"><header className="flex flex-wrap justify-between gap-3"><div><h1 className="text-2xl font-semibold">Label candidate discovery</h1><p>Which local PHASE terms associate with supplied experimental labels?</p></div><div className="flex gap-2"><button className="rounded border border-gray-500 px-3 py-2" onClick={() => setHelp(true)}><CircleHelp className="mr-1 inline h-4 w-4" />Help</button><button className="rounded bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-50" disabled={!context || !!job} onClick={() => setModal(true)}><Plus className="mr-1 inline h-4 w-4" />New analysis</button></div></header>
    <div className="flex gap-4 text-sm"><Link to={`${base}/experimental_benchmarks?cluster_id=${cluster}`}>Structure benchmark &amp; label schemes</Link><Link to={`${base}/sampling/comparative_report?cluster_id=${cluster}`}>Comparative report</Link></div>
    {error && <p role="alert" className="rounded border border-red-500 p-3">{error}</p>}
    {job && <section role="status"><p>{status?.meta?.status || 'Candidate discovery queued'} · {status?.meta?.progress || 0}%</p><progress className="w-full" max="100" value={status?.meta?.progress || 0} /></section>}
    <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]"><aside className="space-y-3 rounded border border-gray-500 p-3"><label>Cluster<select className="w-full rounded border border-gray-500 p-2" value={cluster} onChange={(e) => { setCluster(e.target.value); setSelected(''); setQuery({ cluster_id: e.target.value }); }}><option value="">Choose cluster</option>{(system?.metastable_clusters || []).filter((c) => c.path).map((c) => <option key={c.cluster_id} value={c.cluster_id}>{c.name || c.cluster_id}</option>)}</select></label><h2 className="font-semibold">Existing discoveries</h2>{context?.analyses.map((analysis) => <article key={analysis.analysis_id} className={`rounded border p-2 ${selected === analysis.analysis_id ? 'border-blue-500' : 'border-gray-500'}`}><button className="w-full break-words text-left" onClick={() => setSelected(analysis.analysis_id)} title={analysis.name}>{analysis.name}<small className="block">{analysis.state_ids.length} structures · {analysis.sources.length} axes</small></button><button className="mt-1 text-xs text-red-500" onClick={() => remove(analysis.analysis_id)}>Delete</button></article>)}</aside><main className="min-w-0">{report ? <LabelCandidateResults key={selected} report={report} endpoint={`${endpoint}/analyses/${selected}`} clusterId={cluster} projectId={projectId} systemId={systemId} system={system} /> : <p>Select a discovery result or create one from an existing benchmark/report. No new Potts fitting is required.</p>}</main></div>
    {modal && context && <LabelCandidateSetup context={context} endpoint={endpoint} schemeEndpoint={`${base}/experimental-benchmarks/label-schemes`} clusterId={cluster} onSubmit={submit} onClose={() => setModal(false)} busy={busy} />}
    <HelpDrawer open={help} onClose={() => setHelp(false)} title="Label candidate discovery" docPath="/docs/label_candidate_discovery.md" />
  </div>;
}
