import { useEffect, useId, useState } from 'react';

export function StateLabelInput({ value, onChange, catalog = [], label = 'State labels' }) {
  const [text, setText] = useState('');
  const id = useId();
  const add = () => {
    const name = text.trim().replace(/\s+/g, ' ');
    if (!name) return;
    const canonical = catalog.find((tag) => tag.toLocaleLowerCase() === name.toLocaleLowerCase()) || name;
    if (!value.some((tag) => tag.toLocaleLowerCase() === canonical.toLocaleLowerCase())) onChange([...value, canonical]);
    setText('');
  };
  return <fieldset className="space-y-2"><legend className="text-sm font-medium">{label}</legend><div className="flex flex-wrap gap-1">{value.map((tag) => <span className="inline-flex items-center gap-2 rounded-full border border-blue-500/50 px-2 py-1 text-xs" key={tag}>{tag}<button type="button" aria-label={`Remove label ${tag}`} onClick={() => onChange(value.filter((v) => v !== tag))}>×</button></span>)}</div><div className="flex gap-2"><input aria-label={`${label}: new label`} className="min-w-0 flex-1 rounded border border-gray-500 bg-transparent px-2 py-1 text-sm" maxLength={80} list={id} value={text} placeholder="Choose or create a label" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} /><datalist id={id}>{catalog.map((tag) => <option key={tag} value={tag} />)}</datalist><button type="button" className="rounded border border-blue-500 px-2 py-1 text-sm" disabled={!text.trim()} onClick={add}>Add label</button></div><p className="text-xs opacity-70">Multiple labels are allowed, e.g. Antagonist and ZMA. Press Enter or Add label for each.</p></fieldset>;
}

export default function StateLabelsEditor({ state, catalog, onSave }) {
  const signature = JSON.stringify(state.labels || []);
  const [labels, setLabels] = useState(state.labels || []), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { setLabels(JSON.parse(signature)); }, [signature, state.state_id]);
  const save = async () => { setBusy(true); setError(''); try { await onSave(state.state_id, labels); } catch (err) { setError(err.message); } finally { setBusy(false); } };
  return <section className="space-y-2"><div className="flex flex-wrap gap-1">{state.labels?.map((tag) => <span key={tag} className="rounded-full border border-blue-500/50 px-2 py-1 text-xs">{tag}</span>)}</div><details><summary className="cursor-pointer text-sm">Edit state labels</summary><div className="space-y-2 pt-2"><StateLabelInput value={labels} onChange={setLabels} catalog={catalog} label={`Labels for ${state.name}`} /><button type="button" className="rounded bg-blue-700 px-3 py-1 text-sm text-white disabled:opacity-50" disabled={busy || JSON.stringify(labels) === signature} onClick={save}>{busy ? 'Saving labels...' : 'Save labels'}</button>{error && <p role="alert" className="text-sm text-red-500">{error}</p>}</div></details></section>;
}
