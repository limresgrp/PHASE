import { useState } from 'react';
import { requestJSON } from '../../api/client';

export default function CommonSupportButton({ projectId, systemId, clusterId, analysisType, analysisId }) {
  const [open, setOpen] = useState(false), [data, setData] = useState(null), [error, setError] = useState('');
  const show = async () => {
    setOpen(true); setData(null); setError('');
    try {
      const base = `/projects/${encodeURIComponent(projectId)}/systems/${encodeURIComponent(systemId)}/metastable/clusters/${encodeURIComponent(clusterId)}/analyses/${encodeURIComponent(analysisType)}/${encodeURIComponent(analysisId)}`;
      setData(await requestJSON(`${base}/support`));
    } catch (err) { setError(err.message); }
  };
  const list = (rows) => rows.map((r) => `${r.name} (${r.key})${r.substitutions?.length ? ` [substitution: ${r.substitutions.map((s) => `${s.state_id}: ${s.reference_name}->${s.actual_name}`).join("; ")}]` : ""}`).join(', ');
  return <><button type="button" disabled={!analysisId} onClick={show} className="rounded border border-blue-500 px-3 py-2 text-sm">Inspect common support</button>
    {open && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"><section role="dialog" aria-modal="true" aria-label="Common support" className="max-h-[90vh] w-full max-w-4xl space-y-4 overflow-auto rounded-lg border border-gray-600 bg-gray-800 p-5 text-gray-100">
      <header className="flex justify-between"><h2 className="text-lg font-semibold">Common support</h2><button onClick={() => setOpen(false)}>Close</button></header>
      {error ? <p role="alert">{error}</p> : !data ? <p>Loading saved support...</p> : <>
        <p>{data.residue_count} / {data.total_residues} residues | {data.edge_count} / {data.total_edges} interactions. Scoring mode: {data.support_mode}.</p><p className="text-sm">{data.note}</p>
        <details open><summary>Included residues</summary><p className="mt-2 break-words text-sm">{list(data.residues) || 'None'}</p></details>
        <details><summary>Excluded residues ({data.excluded.length})</summary><p className="mt-2 break-words text-sm">{list(data.excluded) || 'None'}</p></details>
        <h3 className="font-semibold">Saved selection coverage</h3><p className="text-xs">Coverage concerns this frozen analysis cohort, not only the currently displayed structures. Saved selections are read from this cluster.</p>
        {data.selections.map((s) => <section className="rounded border border-gray-600 p-2" key={s.setup_id}><strong>{s.name}</strong>: {s.covered} / {s.total} residues | {s.complete ? 'Fully covered' : s.outside_basis ? 'No matching residues in this basis' : 'Partially covered'}{!!s.excluded.length && <p className="text-sm">Excluded: {list(s.excluded)}</p>}</section>)}
        {!data.selections.length && <p>No saved residue selections in this cluster.</p>}
      </>}
    </section></div>}
  </>;
}
