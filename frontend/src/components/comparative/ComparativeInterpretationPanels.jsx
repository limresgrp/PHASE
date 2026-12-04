import { useState } from 'react';
import { comparisonNames } from './comparativeDisplay';
import { ReportPlot, number } from './ComparativeReportPlots';

export function ContributionBalance({ report, pair }) {
  const names = comparisonNames(report, pair);
  const balance = pair.balance;
  if (!balance) return null;
  const rawResidual = report.support_mode === 'raw' && pair.global_delta != null
    ? pair.global_delta - (balance.total.net ?? 0) : 0;
  const labels = ['Residues', 'Interactions', ...(report.support_mode === 'raw' ? ['Coverage residual'] : []), 'Net'];
  return <section className="space-y-3"><h2 className="text-lg font-semibold">What drives the net difference?</h2>
    <p className="text-sm">{names.second} minus {names.first}. Blue increases the score toward {names.b}; red decreases it toward {names.a}. Large opposing terms can leave a small net change.</p>
    <div className="grid gap-3 xl:grid-cols-2"><ReportPlot title="Residues + interactions = net score change" data={[{
      type: 'waterfall', x: labels, y: [balance.nodes.net, balance.edges.net, ...(report.support_mode === 'raw' ? [rawResidual] : []), pair.global_delta],
      measure: labels.map((_, index) => index === labels.length - 1 ? 'total' : 'relative'), increasing: { marker: { color: '#2166ac' } }, decreasing: { marker: { color: '#b2182b' } },
      totals: { marker: { color: '#475569' } }, connector: { line: { color: '#94a3b8' } },
      hovertemplate: '%{x}: %{y:.5f}<extra></extra>',
    }]} layout={{ yaxis: { title: 'Second − first model-score change' } }} explanation="Residue and interaction totals use paired supported terms. Raw one-sided coverage changes, if any, are separate from this decomposition." />
    <div className="rounded border border-gray-500/40 p-4 space-y-2"><h3 className="font-semibold">Opposing contributions</h3>
      <p>Sum toward {names.b}: <strong>{number(balance.total.positive)}</strong></p><p>Sum toward {names.a}: <strong>{number(balance.total.negative)}</strong></p>
      <p>Total absolute change: <strong>{number(balance.total.absolute)}</strong></p>
      <p>Cancellation: <strong>{balance.total.cancellation == null ? 'unavailable (no change)' : `${(balance.total.cancellation * 100).toFixed(1)}%`}</strong></p>
      <p className="text-xs">Cancellation = 1 − |net| / sum of absolute term changes. This is bookkeeping, not uncertainty or statistical significance. {balance.total.changed} changed / {balance.total.supported} paired terms; exact zero is unchanged.</p>
      {report.support_mode === 'raw' && <p className="text-amber-500">Raw displayed net can also include unmatched observations. Compare the whole-protein drill-down below for the coverage residual.</p>}
    </div></div>
  </section>;
}

export function LocalSimilarity({ report, onPair }) {
  const [open, setOpen] = useState(false), [page, setPage] = useState(0);
  const similarity = report.local_similarity;
  if (!similarity) return null;
  const start = page * 30, states = report.states.slice(start, start + 30);
  return <section className="space-y-2"><h2 className="font-semibold">Local contribution-profile similarity</h2>
    <p className="text-sm">Distance = 1 − Pearson correlation of raw node/edge model contrasts, on {similarity.term_count} common terms across all {report.states.length} structures. Smaller means more similar score patterns, not smaller coordinate RMSD. Constant or insufficient profiles are unavailable. This does not identify statistically significant outliers.</p>
    <button className="rounded border border-gray-500 px-3 py-2" onClick={() => setOpen((value) => !value)}>{open ? 'Hide local similarity matrix' : 'Show local similarity matrix'}</button>
    {open && <>{report.states.length > 30 && <div><button disabled={!page} onClick={() => setPage(page - 1)}>Previous rows</button><span className="mx-2">Rows {start + 1}–{start + states.length}</span><button disabled={start + 30 >= report.states.length} onClick={() => setPage(page + 1)}>Next rows</button></div>}
      <ReportPlot title="Local profile distance: 0 identical · 1 uncorrelated · 2 opposite" data={[{ type: 'heatmap', x: report.states.map((_, i) => i), y: states.map((_, i) => start + i),
        z: states.map((_, i) => similarity.distances[start + i]), colorscale: 'YlGnBu', zmin: 0, zmax: 2, hoverongaps: false,
        text: states.map((state) => report.states.map((other) => `${state.name} / ${other.name}`)),
        colorbar: { title: { text: '1 − r' }, thickness: 12 }, hovertemplate: '%{text}<br>Distance: %{z:.4f}<extra></extra>' }]} layout={{ height: Math.min(650, 200 + states.length * 15),
        xaxis: { title: 'Structure', tickvals: report.states.map((_, i) => i), ticktext: report.states.map((s) => s.name), tickangle: -60 },
        yaxis: { title: 'Structure', tickvals: states.map((_, i) => start + i), ticktext: states.map((s) => s.name), autorange: 'reversed' } }}
        onClick={(event) => { const point = event.points?.[0]; if (point && point.x !== point.y) onPair(Number(point.y), Number(point.x)); }}
        explanation="Click a cell to compare its row structure (first) with its column structure (second). Pagination does not change scoring support. Correlation is insensitive to uniform offsets and positive rescaling, unlike the global score." />
    </>}
  </section>;
}

export function IdentityQC({ report }) {
  const qc = report.identity_qc;
  if (!qc) return null;
  return <section className="rounded border border-amber-500/60 p-4 space-y-2"><h2 className="font-semibold">Sequence identity and mutations</h2>
    <p>Common support means mapped, usable observations—not necessarily the same amino acid. A mutation can have a valid cluster assignment without being chemically comparable to the reference site.</p>
    <p><strong>{qc.mutated_keys.length} distinct mismatched sites across this report.</strong> {report.mutation_policy === 'exclude' ? `Excluded ${qc.excluded_nodes} residue sites and ${qc.excluded_edges} incident model edges from every report structure (${qc.removed_common_nodes} nodes and ${qc.removed_common_edges} edges were in the original common support). Scores, ranks and plots are recomputed as a read-only projection.` : 'Original scores retained, including assigned mismatches. Use the sidebar exclusion option for a mutation-controlled sensitivity check.'}</p>
    <p className="text-xs">Protonation aliases such as HIE/HIS and CYX/CYS are compared by base identity, not flagged as mutations. Unknown identity is not treated as a verified match. No UniProt numbering is inferred from offsets. {qc.provenance}.</p>
    <details><summary>Mutation and unknown-identity counts by structure</summary><div className="max-h-64 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Structure</th><th>Mismatched sites</th><th>Unknown identities</th></tr></thead><tbody>{qc.states.map((row) => <tr key={row.state_id}><td>{report.states.find((state) => state.state_id === row.state_id)?.name}</td><td>{row.mutations}</td><td>{row.unknown}</td></tr>)}</tbody></table></div></details>
  </section>;
}
