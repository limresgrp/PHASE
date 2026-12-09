import { useEffect, useState } from 'react';

export function StateLabelInput({ value, onChange, catalog = [], label = 'State labels' }) {
  const available = catalog.filter((tag) => !value.includes(tag));
  return <fieldset className="space-y-2"><legend className="text-sm font-medium">{label}</legend>
    <div className="flex flex-wrap gap-1">{value.map((tag) => <span className="inline-flex items-center gap-2 rounded-full border border-blue-500/50 px-2 py-1 text-xs" key={tag}>{tag}<button type="button" aria-label={`Remove label ${tag}`} onClick={() => onChange(value.filter((v) => v !== tag))}>×</button></span>)}</div>
    <select aria-label={`${label}: select label`} className="w-full rounded border border-gray-500 bg-gray-900 px-2 py-1 text-sm text-gray-100" value="" disabled={!available.length || value.length >= 64} onChange={(e) => { if (available.includes(e.target.value)) onChange([...value, e.target.value]); }}>
      <option value="">{catalog.length ? (available.length ? 'Select a label to add' : 'All labels selected') : 'No labels created yet'}</option>
      {available.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
    </select>
    <p className="text-xs opacity-70">Select one or more labels. Create new ones in the System page's Labels section.</p>
  </fieldset>;
}

export default function StateLabelsEditor({ state, catalog, onSave }) {
  const signature = JSON.stringify(state.labels || []);
  const [labels, setLabels] = useState(state.labels || []), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { setLabels(JSON.parse(signature)); }, [signature, state.state_id]);
  const save = async () => { setBusy(true); setError(''); try { await onSave(state.state_id, labels); } catch (err) { setError(err.message); } finally { setBusy(false); } };
  return <section className="space-y-2"><div className="flex flex-wrap gap-1">{state.labels?.map((tag) => <span key={tag} className="rounded-full border border-blue-500/50 px-2 py-1 text-xs">{tag}</span>)}</div><details><summary className="cursor-pointer text-sm">Edit state labels</summary><div className="space-y-2 pt-2"><StateLabelInput value={labels} onChange={setLabels} catalog={catalog} label={`Labels for ${state.name}`} /><button type="button" className="rounded bg-blue-700 px-3 py-1 text-sm text-white disabled:opacity-50" disabled={busy || JSON.stringify(labels) === signature} onClick={save}>{busy ? 'Saving labels...' : 'Save labels'}</button>{error && <p role="alert" className="text-sm text-red-500">{error}</p>}</div></details></section>;
}
