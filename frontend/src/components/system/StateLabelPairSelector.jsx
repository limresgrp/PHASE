export function labelCohort(states, pair, policy = 'error') {
  const [a, b] = pair;
  const ready = !!a && !!b && a !== b;
  const matching = ready ? states.filter((s) => (s.labels || []).includes(a) || (s.labels || []).includes(b)) : [];
  const overlap = matching.filter((s) => s.labels.includes(a) && s.labels.includes(b));
  const selected = matching.filter((s) => !overlap.includes(s));
  const counts = Object.fromEntries(pair.filter(Boolean).map((tag) => [tag, selected.filter((s) => s.labels.includes(tag)).length]));
  return { states: selected, overlap, counts, valid: ready && (policy === 'exclude' || !overlap.length) && pair.every((tag) => counts[tag] > 0) };
}

export default function StateLabelPairSelector({ states, catalog, pair, onChange, overlapPolicy, onOverlapChange }) {
  const cohort = labelCohort(states, pair, overlapPolicy);
  return <section className="space-y-2 rounded border border-gray-500 p-3">
    <p className="text-sm">Choose two state labels. All matching states are included automatically. Create or edit labels on System → States; additional tags such as ligand names do not change group membership.</p>
    <div className="grid gap-3 md:grid-cols-2">{pair.map((tag, i) => <label key={i}>Label {i === 0 ? 'A' : 'B'}<select aria-label={`Label ${i === 0 ? 'A' : 'B'}`} className="block w-full rounded border border-gray-500 p-2" value={tag} onChange={(e) => onChange(pair.map((old, j) => j === i ? e.target.value : old))}><option value="">Choose label</option>{catalog.map((label) => <option key={label} value={label}>{label}</option>)}</select></label>)}</div>
    <p className="text-sm">{Object.entries(cohort.counts).map(([tag, n]) => `${tag}: ${n} states`).join(' · ')}</p>
    {!!cohort.overlap.length && <div className="text-sm"><p>Both labels: {cohort.overlap.map((s) => s.name).join(', ')}. A state cannot enter both comparison groups.</p><label><input type="checkbox" checked={overlapPolicy === 'exclude'} onChange={(e) => onOverlapChange(e.target.checked ? 'exclude' : 'error')} /> Explicitly exclude these overlapping states (recorded in analysis metadata)</label></div>}
    {!catalog.length && <p>Add state labels on the System page first.</p>}
  </section>;
}
