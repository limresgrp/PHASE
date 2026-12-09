import CommonSupportButton from '../components/common/CommonSupportButton';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Plus, CircleHelp, Trash2 } from 'lucide-react';
import { fetchSystem, fetchClusterAnalyses, deleteClusterAnalysis } from '../api/projects';
import { requestJSON } from '../api/client';
import { fetchJobStatus } from '../api/jobs';
import HelpDrawer from '../components/common/HelpDrawer';
import ComparativeReportSetup from '../components/comparative/ComparativeReportSetup';
import ComparativeReportResults from '../components/comparative/ComparativeReportResults';

const TYPE = 'comparative_structural_report';
export default function ComparativeReportPage() {
  const { projectId, systemId } = useParams();
  const [query, setQuery] = useSearchParams();
  const [mutationPolicy, setMutationPolicy] = useState('include');
  const [loadingResult, setLoadingResult] = useState(false);
  const [system, setSystem] = useState(null), [clusterId, setClusterId] = useState(query.get('cluster_id') || '');
  const [context, setContext] = useState(null), [analyses, setAnalyses] = useState([]), [selected, setSelected] = useState('');
  const [result, setResult] = useState(null), [error, setError] = useState(''), [job, setJob] = useState(null), [status, setStatus] = useState(null);
  const [modal, setModal] = useState(false), [help, setHelp] = useState(false), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const base = `/projects/${encodeURIComponent(projectId)}/systems/${encodeURIComponent(systemId)}`;
  const api = `${base}/comparative-reports`;
  useEffect(() => { let active = true; fetchSystem(projectId, systemId).then((s) => { if (active) { setSystem(s); setClusterId((old) => old || s.metastable_clusters?.find((c) => c.path)?.cluster_id || ''); } }).catch((e) => { if (active) setError(e.message); }); return () => { active = false; }; }, [projectId, systemId]);
  useEffect(() => {
    if (!clusterId) return undefined;
    let active = true; setContext(null);
    Promise.all([requestJSON(`${api}/context?cluster_id=${encodeURIComponent(clusterId)}`), fetchClusterAnalyses(projectId, systemId, clusterId, { analysisType: TYPE })])
      .then(([choices, list]) => { if (active) { setContext(choices); setAnalyses(list.analyses || []); setSelected((old) => list.analyses?.some((a) => a.analysis_id === old) ? old : list.analyses?.[0]?.analysis_id || ''); } }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, projectId, systemId, clusterId, revision]);
  useEffect(() => {
    setResult((current) => current?.metadata?.analysis_id === selected ? current : null);
    if (!selected || !clusterId) { setLoadingResult(false); return undefined; }
    let active = true; setLoadingResult(true); setError('');
    requestJSON(`${api}/analyses/${selected}?cluster_id=${encodeURIComponent(clusterId)}&mutation_policy=${mutationPolicy}`).then((r) => { if (active) setResult(r); }).catch((e) => { if (active) setError(e.message); }).finally(() => { if (active) setLoadingResult(false); });
    return () => { active = false; };
  }, [api, selected, clusterId, mutationPolicy]);
  useEffect(() => {
    if (!job) return undefined;
    let active = true, timer;
    const poll = async () => {
      try { const next = await fetchJobStatus(job); if (!active) return; setStatus(next);
        if (next.status === 'finished') { setJob(null); setSelected(next.result?.results?.analysis_id || ''); setRevision((v) => v + 1); return; }
        if (['failed', 'canceled', 'stopped'].includes(next.status)) { setError(next.meta?.error || next.result?.error || 'Report failed.'); setJob(null); return; }
      } catch (e) { if (active) setError(e.message); }
      if (active) timer = setTimeout(poll, 2000);
    }; poll(); return () => { active = false; clearTimeout(timer); };
  }, [job]);
  const remove = async (analysis) => {
    if (!window.confirm(`Delete report "${analysis.name}"? Only its saved analysis folder will be removed.`)) return;
    try {
      await deleteClusterAnalysis(projectId, systemId, clusterId, TYPE, analysis.analysis_id);
      if (selected === analysis.analysis_id) { setSelected(''); setResult(null); }
      setRevision((v) => v + 1);
    } catch (err) { setError(err.message); }
  };
  const submit = async (params) => { setBusy(true); setError(''); try { const response = await requestJSON(`${api}/analyses`, { method: 'POST', body: { ...params, cluster_id: clusterId } }); setJob(response.job_id); setStatus(null); setModal(false); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  return <div className="space-y-4 p-4 text-gray-100"><header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold">Comparative Structural Report</h1><p className="text-sm">Which selected regions account for model-score differences between structures?</p></div><div className="flex gap-2"><button className="rounded border border-gray-600 px-3 py-2" onClick={() => setHelp(true)}><CircleHelp className="mr-1 inline h-4 w-4" />Help</button><button className="rounded bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-50" disabled={!context || !!job} onClick={() => setModal(true)}><Plus className="mr-1 inline h-4 w-4" />New report</button></div></header>
    <div className="flex gap-3 text-sm"><Link to={`${base}/sampling/delta_eval?cluster_id=${clusterId}`}>Model-pair analyses</Link><Link to={`${base}/residue_selections?cluster_id=${clusterId}`}>Create or combine residue selections</Link></div>
    {error && <p role="alert" className="rounded border border-red-500 p-3 text-red-500">{error}</p>}
    {job && <section role="status" className="rounded border border-gray-600 p-3"><p>{status?.meta?.status || 'Report queued'} · {status?.meta?.progress || 0}%</p><progress className="w-full" max="100" value={status?.meta?.progress || 0} /></section>}
    <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]"><aside className="space-y-3 rounded border border-gray-600 p-3"><label>Cluster<select className="mt-1 w-full rounded border border-gray-600 bg-gray-900 p-2" value={clusterId} onChange={(e) => { setClusterId(e.target.value); setSelected(''); setQuery({ cluster_id: e.target.value }); }}><option value="">Choose cluster</option>{(system?.metastable_clusters || []).filter((c) => c.path).map((c) => <option key={c.cluster_id} value={c.cluster_id}>{c.name || c.cluster_id}</option>)}</select></label><label className="block">Sequence mismatches<select aria-label="Sequence mismatch policy" className="mt-1 w-full rounded border border-gray-600 p-2" value={mutationPolicy} onChange={(e) => setMutationPolicy(e.target.value)}><option value="include">Original scores + mutation warnings</option><option value="exclude">Exclude mismatches + incident edges</option></select></label><p className="text-xs">Exclusion is a read-only projection across every report structure; stored results stay unchanged. Unknown identities are not assumed to match.</p><h2 className="font-semibold">Existing reports</h2>{analyses.map((a) => <div key={a.analysis_id} className="space-y-1"><button className={`w-full break-words rounded border p-2 text-left text-sm ${selected === a.analysis_id ? 'border-blue-500' : 'border-gray-600'}`} onClick={() => setSelected(a.analysis_id)}>{a.name}<small className="block">{a.state_ids?.length} states · {a.selection_ids?.length} regions</small></button><button aria-label={`Delete report ${a.name}`} className="rounded border border-gray-600 p-1 text-red-400" onClick={() => remove(a)}><Trash2 size={16} /></button></div>)}</aside><main className="min-w-0" aria-busy={loadingResult}>{loadingResult && <p role="status">Updating report display and fixed scoring support...</p>}{result ? <><CommonSupportButton projectId={projectId} systemId={systemId} clusterId={clusterId} analysisType={TYPE} analysisId={selected} /><ComparativeReportResults key={selected} report={result} endpoint={`${api}/analyses/${selected}`} projectId={projectId} systemId={systemId} clusterId={clusterId} system={system} /></> : <p>Select an existing report or create one. No new Potts fitting is required.</p>}</main></div>
    {modal && context && <ComparativeReportSetup previewEndpoint={`${api}/support-preview`} clusterId={clusterId} context={context} busy={busy} onClose={() => setModal(false)} onSubmit={submit} />}
    <HelpDrawer open={help} onClose={() => setHelp(false)} title="Comparative Structural Report" docPath="/docs/comparative_structural_report.md" />
  </div>;
}
