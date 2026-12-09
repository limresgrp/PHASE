import { useState } from 'react';
import { createSystemLabel } from '../../api/projects';

export default function SystemLabelsPanel({ projectId, systemId, catalog = [], states = [], onChanged }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const duplicate = catalog.some((tag) => tag.toLocaleLowerCase() === name.trim().replace(/\s+/g, ' ').toLocaleLowerCase());
  const create = async (event) => {
    event.preventDefault();
    if (!name.trim() || duplicate || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await createSystemLabel(projectId, systemId, name.trim());
      await onChanged();
      setNotice(`Label "${name.trim()}" is ready to assign to states.`);
      setName('');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  return <section aria-label="System labels" className="space-y-3 rounded-lg border border-gray-700 bg-gray-800 p-4">
    <header><h2 className="text-lg font-semibold text-gray-100">Labels</h2><p className="text-sm text-gray-400">Create reusable labels here, then select them when adding or editing states. A state can have multiple labels, such as Antagonist and ZMA.</p></header>
    <form onSubmit={create} className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 text-sm text-gray-300">New label<input className="mt-1 block w-full rounded border border-gray-600 bg-gray-900 px-3 py-2 text-gray-100" maxLength={80} value={name} disabled={busy} onChange={(event) => { setName(event.target.value); setNotice(''); setError(''); }} placeholder="e.g. Antagonist" /></label>
      <button type="submit" disabled={busy || !name.trim() || duplicate} className="rounded bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Creating...' : 'Create label'}</button>
    </form>
    {duplicate && <p className="text-xs text-amber-400">This label already exists; select it on a state.</p>}
    {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    {notice && <p role="status" className="text-sm text-gray-300">{notice}</p>}
    <div className="flex max-h-48 flex-wrap gap-2 overflow-auto">{catalog.map((tag) => {
      const members = states.filter((state) => (state.labels || []).includes(tag));
      return <span key={tag} title={members.length ? members.map((state) => state.name).join(', ') : 'Not assigned to any state yet'} className="rounded-full border border-blue-500/50 px-3 py-1 text-sm text-gray-200">{tag} <span className="opacity-70">({members.length})</span></span>;
    })}</div>
    <p className="text-xs text-gray-400">{catalog.length ? 'Counts show assigned states; hover over a label to see their names. Creating a label does not assign it to any state.' : 'No labels yet. Create your first label above.'}</p>
  </section>;
}
