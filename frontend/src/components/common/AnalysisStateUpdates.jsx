import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { requestJSON } from '../../api/client';
import { fetchJobStatus } from '../../api/jobs';

const button = 'rounded border border-gray-600 px-2 py-1 text-xs disabled:opacity-50';

/** Shared, metadata-only coverage check; no trajectories or analysis NPZs are loaded. */
export default function AnalysisStateUpdates({ projectId, systemId, clusterId, analyses, onUpdated }) {
  const [coverage, setCoverage] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(null);
  const [status, setStatus] = useState(null);
  const [message, setMessage] = useState('');
  const updated = useRef(onUpdated);
  updated.current = onUpdated;
  const ids = analyses.map((a) => `${a.analysis_type}:${a.analysis_id}`).sort().join('|');
  const base = `/projects/${encodeURIComponent(projectId)}/systems/${encodeURIComponent(systemId)}/metastable/clusters/${encodeURIComponent(clusterId)}/analysis-updates`;

  useEffect(() => {
    setDialog(null); setJob(null); setStatus(null); setMessage('');
  }, [base]);

  useEffect(() => {
    setCoverage([]); setError('');
    if (!clusterId || !ids) return undefined;
    let active = true;
    setLoading(true);
    requestJSON(base).then((response) => { if (active) setCoverage(response.analyses || []); })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [base, clusterId, ids, revision]);

  useEffect(() => {
    if (!job) return undefined;
    let active = true, timer;
    const poll = async () => {
      try {
        const next = await fetchJobStatus(job);
        if (!active) return;
        setStatus(next);
        if (next.status === 'finished') {
          setJob(null); setRevision((v) => v + 1);
          setMessage('Updated analysis ready. The existing result was replaced; its ID and links are unchanged.');
          await updated.current?.(next.result?.results);
          return;
        }
        if (['failed', 'canceled', 'stopped'].includes(next.status)) {
          setError(next.meta?.error || next.result?.error || next.meta?.status || 'Analysis update failed.');
          setJob(null); return;
        }
      } catch (e) { if (active) setError(e.message); }
      if (active) timer = setTimeout(poll, 2000);
    };
    poll();
    return () => { active = false; clearTimeout(timer); };
  }, [job]);

  const open = (analysis, item) => {
    setDialog({ analysis, ...item }); setError(''); setMessage('');
    setSelected(item.missing_states.filter((s) => s.eligible).map((s) => s.state_id));
  };
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const response = await requestJSON(`${base}/${dialog.analysis.analysis_type}/${dialog.analysis.analysis_id}`, {
        method: 'POST', body: { state_ids: selected, source_revision: dialog.source_revision },
      });
      setJob(response.job_id); setStatus(null); setDialog(null);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const entries = analyses.map((analysis) => ({ analysis, item: coverage.find((c) => c.analysis_id === analysis.analysis_id && c.analysis_type === analysis.analysis_type) })).filter(({ item }) => item);
  const uncovered = entries.filter(({ item }) => !item.not_applicable && item.missing_states?.length);
  const failedChecks = entries.filter(({ item }) => item.error).length;

  return <section className="space-y-2 rounded border border-gray-600 p-2 text-sm" aria-label="Analysis state coverage">
    <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">State coverage</h3>
      <button className={button} onClick={() => setRevision((v) => v + 1)} disabled={loading || !!job || busy} title="Check for states added since the analyses ran"><RefreshCw className="mr-1 inline h-3 w-3" />Check</button></div>
    {loading && <p className="text-xs">Checking included states...</p>}
    {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
    {!loading && failedChecks > 0 && <p role="alert" className="text-xs text-red-500">Coverage unavailable for {failedChecks} analyses. Try Check again.</p>}
    {message && <p role="status" className="text-xs">{message}</p>}
    {job && <div role="status"><p className="text-xs">{status?.meta?.status || 'Update queued'} · {status?.meta?.progress || 0}%</p><progress className="w-full" max="100" value={status?.meta?.progress || 0} /></div>}
    {!loading && !error && !failedChecks && !uncovered.length && <p className="text-xs">No analyses with uncovered states.</p>}
    {!loading && uncovered.map(({ analysis, item }) => {
      return <div key={`${analysis.analysis_type}:${analysis.analysis_id}`} className="space-y-1 border-t border-gray-600 pt-2">
        <p className="break-words text-xs font-medium">{analysis.name || `${analysis.model_a_name || analysis.model_a_id} / ${analysis.model_b_name || analysis.model_b_id}`}</p>
        <p className="text-xs">{item.missing_states.length} states not included · {item.missing_states.filter((s) => s.eligible).length} ready to add</p>
        <button className={`${button} text-blue-500`} disabled={!!job || busy} onClick={() => open(analysis, item)}>Review &amp; update</button>
      </div>;
    })}
    {dialog && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div role="dialog" aria-modal="true" aria-label="Update analysis states" className="max-h-[85vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-lg border border-gray-600 bg-gray-900 p-5 text-gray-100 shadow-xl">
        <div className="flex items-start justify-between gap-4"><h2 className="font-semibold">Include missing states</h2><button aria-label="Close update panel" disabled={busy} onClick={() => setDialog(null)}><X size={18} /></button></div>
        <p className="break-words text-sm">{dialog.analysis.name || `${dialog.analysis.model_a_name || dialog.analysis.model_a_id} / ${dialog.analysis.model_b_name || dialog.analysis.model_b_id}`}</p>
        <p className="text-xs">Keeps all original inputs, model endpoints, reference groups and saved settings. New states use all frames; existing random frame limits are preserved. Missing cluster assignments are built with one process. No models are fitted.</p>
        <p className="text-xs">Replaces this analysis in place, keeping its ID, name and links. The previous result stays available until computation succeeds. New benchmark structures retain the original label snapshot and are initially unlabelled.</p>
        <div className="flex gap-2"><button className={button} onClick={() => setSelected(dialog.missing_states.filter((s) => s.eligible).map((s) => s.state_id))}>Select ready states</button><button className={button} onClick={() => setSelected([])}>Clear</button></div>
        <div className="space-y-3">{dialog.missing_states.map((state) => <label className="block text-sm" key={state.state_id}>
          <input type="checkbox" disabled={!state.eligible || busy} checked={selected.includes(state.state_id)} onChange={(e) => setSelected((prev) => e.target.checked ? [...prev, state.state_id] : prev.filter((id) => id !== state.state_id))} /> {state.name} · {state.n_frames} frames
          <span className="block pl-5 text-xs">{state.reason || (state.needs_assignment ? 'Will assign clusters before updating.' : 'Assigned MD sample ready.')}</span>
        </label>)}</div>
        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        <button disabled={busy || !selected.length} onClick={submit} className="rounded bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Submitting...' : `Update with ${selected.length} states`}</button>
      </div>
    </div>}
  </section>;
}
