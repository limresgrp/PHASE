import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { requestJSON } from '../../api/client';

const Structure = lazy(() => import('../visualization/HotspotStructure'));
const input = 'rounded border border-gray-500 p-2 text-sm';
const substitution = (row) => `${row.reference_name || '?'} → ${row.actual_name || '?'} (${row.target_identity || 'numbering unavailable'})`;
const discriminationColor = (value) => {
  const t = Math.max(0, Math.min(1, value));
  return [12, 112, 99].reduce((color, channel) => (color << 8) | Math.round(240 + (channel - 240) * t), 0);
};

export default function LabelCandidateStructure({ endpoint, query, axis, comparison, report, projectId, systemId, clusterId, system, providedNetwork, automatic = false }) {
  const [loadedNetwork, setNetwork] = useState(null), [error, setError] = useState('');
  const network = providedNetwork ?? loadedNetwork;
  const [projectEdges, setProjectEdges] = useState(automatic), [showEdges, setShowEdges] = useState(!automatic);
  const [mutationScope, setMutationScope] = useState('candidates'), [limit, setLimit] = useState('all');
  const [stateId, setStateId] = useState(() => system?.reference_pdb_file ? '_reference' : Object.values(system?.states || {}).find((s) => s.pdb_file)?.state_id || '');
  const params = new URLSearchParams(query);
  params.delete('offset'); params.delete('limit');
  const filters = params.toString();
  useEffect(() => {
    let active = true; setNetwork(null); setError('');
    if (providedNetwork || axis === '') return undefined;
    requestJSON(`${endpoint}/network?${filters}`).then((data) => { if (active) setNetwork(data); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [endpoint, filters, axis, providedNetwork]);
  const selectedName = stateId === '_reference' ? 'System reference' : report.states.find((s) => s.state_id === stateId)?.name || system?.states?.[stateId]?.name || stateId;
  const knownIdentity = stateId === '_reference' || !!network?.identity_available?.[stateId];
  const mutations = useMemo(() => network?.mutations?.[stateId] || [], [network, stateId]);
  const display = useMemo(() => {
    const rows = limit === 'all' ? network?.terms || [] : (network?.terms || []).slice(0, Number(limit));
    const nodes = [], edges = [], pairs = [], touched = new Set();
    rows.forEach((row) => {
      row.keys.forEach((key) => touched.add(key));
      const value = automatic ? row.discrimination_score : row.rank_biserial;
      const common = { ...row, label: row.canonical_identity, effect: value, color: value };
      if (row.term_type === 'node') nodes.push({ ...common, index: row.residue_indices[0], key: row.keys[0] });
      else { edges.push({ ...common, index: pairs.length }); pairs.push(row.residue_indices); }
    });
    const directNodeCount = nodes.length;
    if (automatic && projectEdges) {
      const projected = new Map(nodes.map((row) => [row.index, row]));
      for (const edge of edges) {
        for (const index of pairs[edge.index]) {
          const previous = projected.get(index);
          if (!previous || edge.color > previous.color) {
            projected.set(index, { ...edge, index, key: network.residue_keys[index],
              label: previous?.label || network.residue_labels?.[network.residue_keys[index]] || network.residue_keys[index], projectedFromEdge: edge.label,
              directNodeScore: previous?.directNodeScore ?? (previous && !previous.projectedFromEdge ? previous.color : null) });
          }
        }
      }
      nodes.splice(0, nodes.length, ...projected.values());
    }
    const markers = mutationScope === 'none' ? [] : mutations.filter((row) => mutationScope === 'all' || touched.has(row.key)).map((row) => ({
      ...(nodes.find((node) => node.key === row.key) || { effect: 0, color: 0 }),
      index: network.residue_keys.indexOf(row.key), key: row.key,
      label: `${row.key}: ${substitution(row)}`, mutationLabel: substitution(row),
      isCandidate: touched.has(row.key), markerColor: 0xf59e0b,
    })).filter((row) => row.index >= 0);
    return { rows, nodes, edges: showEdges || !automatic ? edges : [], interactionCount: edges.length, directNodeCount, markers, touched, data: { residue_keys: network?.residue_keys || [], edges: pairs } };
  }, [network, limit, mutationScope, mutations, automatic, projectEdges, showEdges]);
  const formatRow = useCallback((row) => {
    if (row.mutationLabel) return `${row.label}; ${row.isCandidate ? 'touches a displayed association' : 'context only, not a displayed candidate'}. Orange overrides association color.`;
    if (automatic && row.projectedFromEdge) return `${row.label}; display strength ${row.effect.toFixed(3)} from interaction ${row.projectedFromEdge}; not an independently selected node. Direct node strength: ${row.directNodeScore ?? 'not selected'}. Interaction consensus BY q ${row.consensus_q.toPrecision(3)}; ${row.status}.`;
    if (automatic) return `${row.label}; cross-axis strength ${row.effect.toFixed(3)}; strong on ${row.supporting_axes}/${row.total_axes} axes; consensus BY q ${row.consensus_q.toPrecision(3)}; ${row.status}. No target/reference color direction.`;
    return `${row.label}; rank-biserial ${row.effect.toFixed(3)}: ${row.effect > 0 ? `higher local contribution in ${comparison?.target}` : `higher local contribution in ${comparison?.reference}`}; family q ${row.bh_q == null ? 'unavailable' : row.bh_q.toPrecision(3)}. Association, not causality.`;
  }, [comparison?.target, comparison?.reference, automatic]);
  const cohortMutations = Object.entries(network?.mutations || {}).flatMap(([sid, rows]) => rows.map((row) => ({ ...row, stateName: report.states.find((s) => s.state_id === sid)?.name || sid, stateId: sid })));
  return <section className="space-y-3">
    <h3 className="font-semibold">{comparison?.target} vs {comparison?.reference}: {automatic ? 'automatic discriminative network' : 'residue and interaction associations'}</h3>
    {automatic && <div className="flex flex-wrap gap-3 text-sm"><label><input type="checkbox" checked={projectEdges} onChange={(e) => setProjectEdges(e.target.checked)} /> Color residues touched by selected interactions</label><label><input type="checkbox" checked={showEdges} onChange={(e) => setShowEdges(e.target.checked)} /> Show interaction lines</label><p className="basis-full text-xs">Residue color uses the strongest selected node or touching interaction. Interaction-derived coloring is a display projection, not independent evidence for that residue. Teal does not mean either label is preferred.</p></div>}
    <label>3D term limit <select className={input} value={limit} onChange={(e) => setLimit(e.target.value)}><option value="all">All filtered candidates</option><option value="50">Top 50</option><option value="100">Top 100</option><option value="200">Top 200</option><option value="500">Top 500</option></select></label>
    <label className="ml-3">Orange mutation markers <select className={input} value={mutationScope} onChange={(e) => setMutationScope(e.target.value)}><option value="candidates">Only sites touching displayed nodes or edges</option><option value="all">All known mutations in displayed PDB</option><option value="none">None (keep association colors)</option></select></label>
    <details className="text-sm"><summary className="cursor-pointer">Read the 3D map: candidates, colors &amp; mutations</summary><div className="space-y-2 py-2">{automatic ? <p>Teal intensity is median absolute rank-biserial across this run’s saved axes. It measures discrimination strength, not which label has higher contributions. Only terms passing the automatic criteria are drawn; exploratory terms appear only if explicitly enabled. Orange retains its mutation meaning. A residue may be an endpoint of a discriminative edge without having a discriminative node term.</p> : <><p>A candidate is a residue contribution (node) or interaction contribution (edge) ranked by how differently it behaves between these labels on the selected PHASE axis. It is not automatically statistically significant or a biological switch. Use Maximum q to restrict permutation/FDR evidence, and Minimum |rank-biserial| to require a stronger association.</p>
    <p>The structure shows <strong>all nonzero associations passing the filters</strong>, independently of table pagination. You do not need to select an individual candidate. Selecting a label comparison or changing filters updates this network.</p>
    <p><strong>Red:</strong> higher local contribution in {comparison?.target}. <strong>Blue:</strong> higher in {comparison?.reference}. Color intensity is |rank-biserial| (0–1), not an energy or q-value. Colored residues show node associations; colored lines show interaction associations. A gray residue can still be an endpoint of a colored line. Gray is unselected, zero association, or unavailable—not evidence of no biological effect.</p>
    <p><strong>Orange:</strong> a sequence mismatch in the currently displayed PDB relative to the system reference; it overrides red/blue at that site. By default, only mutations touching displayed candidates are orange, including endpoints of displayed edges. “All known mutations” also marks context-only sites; it does not make them candidates. Mutations in other comparison PDBs do not turn this PDB orange.</p></>}
</div></details>
    {error && <p role="alert">{error}</p>}
    {axis === '' && !automatic ? <p>Choose one PHASE axis for the 3D network; different axes are not silently averaged.</p> : !network ? <p role="status">Loading filtered association network...</p> : <>
      <p>{display.directNodeCount} node terms · {display.interactionCount} interaction terms selected from {network.total} available terms; {display.nodes.length} residues assigned association colors. {display.markers.length} orange sites requested in {selectedName}. Sites without coordinates are skipped by the viewer.</p>
      {!network.total && <p>{automatic ? 'No automatically selected terms; the neutral structure is shown without candidate colors.' : 'No nonzero associations pass these filters. Relax the filters to inspect exploratory candidates.'}</p>}
      {!knownIdentity && <p>Mutation identities for {selectedName} were not saved in this comparison; no orange markers are inferred.</p>}
      <Suspense fallback={<p>Loading 3D component...</p>}><Structure projectId={projectId} systemId={systemId} clusterId={clusterId} system={system} data={display.data} nodes={display.nodes} edges={display.edges} markers={display.markers} signed={!automatic} colorForValue={automatic ? discriminationColor : undefined} maximum={1} onStructureChange={setStateId} formatRow={formatRow}
        title="Filtered label-association network" legend={automatic ? 'Teal = stronger cross-axis discrimination (0–1), not label preference. Residues can inherit a selected interaction’s strength (display projection only). Orange = mutation in the displayed PDB. Gray = not selected or unavailable. Association does not establish causality.' : `Red: higher contribution in ${comparison?.target}; blue: higher in ${comparison?.reference}. Orange: sequence mismatch in the displayed PDB (scope selected above), not an association score. Association does not establish causality.`} /></Suspense>
      <details className="space-y-2"><summary className="cursor-pointer text-sm">Mutations in the displayed PDB</summary><h4 className="font-semibold">Which mutations are in {selectedName}?</h4><p>Reference amino acid → actual amino acid; chain/residue numbering belongs to the displayed PDB. “Touches candidate” includes either endpoint of a displayed interaction.</p>
        {!mutations.length ? <p>{stateId === '_reference' ? 'This is the system reference itself; it has no sequence mismatch relative to itself.' : knownIdentity ? 'No sequence mismatches were recorded for this PDB.' : 'Identity information is unavailable for this PDB.'}</p> : <div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Canonical site</th><th>Reference → PDB substitution</th><th>Touches candidate?</th><th>Orange marker?</th></tr></thead><tbody>{mutations.map((row) => <tr key={row.key}><td>{row.key}</td><td>{substitution(row)}</td><td>{display.touched.has(row.key) ? 'Yes' : 'No — context only'}</td><td>{display.markers.some((m) => m.key === row.key) ? 'Yes' : 'No'}</td></tr>)}</tbody></table></div>}
      </details>
      <details><summary>Sequence mismatches across all structures in this label comparison ({cohortMutations.length})</summary><p>The ranking table Mutation badge refers to any analysis structure, not necessarily the displayed PDB. This inventory includes context-only sites, regardless of candidate filters.</p>{cohortMutations.map((row) => <p key={`${row.stateId}:${row.key}`}>{row.stateName} · {row.key} · {substitution(row)} · {display.touched.has(row.key) ? 'touches displayed candidate' : 'context only'}</p>)}</details>
    </>}
  </section>;
}
