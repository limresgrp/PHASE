import hashlib
import json
from types import SimpleNamespace

import numpy as np
import pytest

from phase.potts.comparative_interpretation import (contribution_stats, identity_snapshot,
                                                   load_interpretation, pair_insights)
from phase.potts.comparative_report import aggregate_report, report_drilldown, export_report, _digest


@pytest.fixture
def saved(tmp_path):
    terms = np.array([[1., 4., 3., 2., np.nan], [5., 2., 3., -1., 8.], [2., 6., 9., 4., 5.]])
    keys, edges = ['res_2', 'res_3', 'res_4'], [(0, 1), (1, 2)]
    states = [dict(state_id=f's{i}', name=f'PDB {i}') for i in range(3)]
    regions = [dict(selection_id='r', name='Pocket', residue_indices=[0, 1])]
    report, arrays = aggregate_report(terms, keys, edges, states, regions)
    report['metadata'] = {'analysis_id': 'test', 'name': 'A / B'}
    (tmp_path / 'report_summary.json').write_text(json.dumps(report))
    np.savez_compressed(tmp_path / 'analysis.npz', **arrays)
    # The mismatch exists ONLY in the third state, not the displayed pair.
    identities = {state['state_id']: [dict(key=key, reference_name='THR', actual_name='ALA' if i == 2 and k == 1 else 'THR',
        target_identity=f'A:{k + 5}', mutated=i == 2 and k == 1) for k, key in enumerate(keys)] for i, state in enumerate(states)}
    (tmp_path / 'residue_identities.json').write_text(json.dumps(identities))
    return tmp_path


def test_frozen_common_support_correlations_and_unchanged_stored_files(saved):
    before = (saved / 'analysis.npz').read_bytes()
    report, arrays, _ = load_interpretation(saved)
    features = arrays['term_contributions'][:, arrays['common_support']]
    np.testing.assert_allclose(report['local_similarity']['distances'], 1 - np.corrcoef(features), atol=1e-15)
    assert report['local_similarity']['term_count'] == 4  # not 5, even for a fully observed pair
    balance = pair_insights(report, arrays, 0, 1)
    assert balance['nodes']['net'] == 2
    assert balance['edges']['net'] == -3
    assert balance['total']['net'] == -1
    assert balance['total']['absolute'] == 9
    assert balance['total']['supported'] == 4
    assert balance['total']['unchanged'] == 1
    assert balance['regions'][0]['net'] == -1
    assert balance['total']['cancellation'] == pytest.approx(8 / 9)
    assert (saved / 'analysis.npz').read_bytes() == before


def test_exclusion_is_all_state_union_and_masks_incident_edges(saved):
    before = (saved / 'report_summary.json').read_bytes()
    report, arrays, identities = view = load_interpretation(saved, mutation_policy='exclude')
    assert report['identity_qc']['excluded_nodes'] == 1
    assert report['identity_qc']['excluded_edges'] == 2
    assert report['common_nodes'] == 2 and report['common_edges'] == 0
    assert arrays['common_support'].tolist() == [True, False, True, False, False]
    assert report['global_scores'] == [4., 8., 11.]
    detail = report_drilldown(saved, 's0', 's1', '_global', interpretation=view)
    assert detail['selection_delta'] == 4
    assert detail['nodes'][1]['sequence_excluded']
    assert detail['nodes'][1]['delta'] is None  # never an invented observed zero
    assert detail['nodes'][1]['identity']['first']['actual_name'] == 'THR'
    assert identities['s2'][1]['actual_name'] == 'ALA'
    assert (saved / 'report_summary.json').read_bytes() == before


def test_no_support_or_constant_profile_is_unavailable_and_raw_coverage_is_explicit(saved):
    assert contribution_stats([np.nan])['net'] is None
    assert contribution_stats([0., 0.])['cancellation'] is None
    with np.load(saved / 'analysis.npz') as archive:
        arrays = dict(archive)
    arrays['term_contributions'][0] = 1.
    np.savez_compressed(saved / 'analysis.npz', **arrays)
    report, _, _ = load_interpretation(saved)
    assert all(value is None for value in report['local_similarity']['distances'][0])


def test_identity_aliases_mutations_unknown_and_stale_alignment(tmp_path):
    pdb = tmp_path / 'source.pdb'; pdb.write_text('original structure')
    ref = tmp_path / 'ref.pdb'; ref.write_text('reference structure')
    digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    mapping = {key: f'resindex {i}' for i, key in enumerate(['res_2', 'res_3', 'res_4', 'res_5'])}
    alignment = dict(target_sha256=digest(pdb), reference_sha256=digest(ref),
        residue_mapping={key: f'A:{i + 10}' for i, key in enumerate(mapping)},
        target_residue_records=[dict(chain_id='A', resid=i + 10, resname=name) for i, name in enumerate(['HIS', 'CYS', 'ALA', 'XXX'])])
    state = SimpleNamespace(reference_alignment=alignment, residue_mapping=mapping)
    system = SimpleNamespace(reference_residue_records=[dict(residue_key=key, resname=name) for key, name in zip(mapping, ['HIE', 'CYX', 'THR', 'GLY'])],
                             states={'s': state}, reference_pdb_file='ref.pdb')
    store = SimpleNamespace(get_system=lambda *a: system, resolve_path=lambda *a: tmp_path / a[-1])
    states = [dict(state_id='s', mapping_sha256=_digest(mapping), pdb_sha256=digest(pdb))]
    rows = identity_snapshot(store, 'p', 's', states, list(mapping))['s']
    assert [r['mutated'] for r in rows] == [False, False, True, None]
    assert rows[2]['target_identity'] == 'A:12' and rows[2]['actual_name'] == 'ALA'
    ref.write_text('changed reference')
    assert all(r['mutated'] is None for r in identity_snapshot(store, 'p', 's', states, list(mapping))['s'])


def test_projection_export_contains_both_stored_and_display_artifacts(saved):
    import zipfile
    view = load_interpretation(saved, mutation_policy='exclude')
    export_report(saved, saved / 'export.zip', state_a_id='s0', state_b_id='s1', selection_id='_global', interpretation=view)
    with zipfile.ZipFile(saved / 'export.zip') as archive:
        projected = json.loads(archive.read('display_projection.json'))
        stored = json.loads(archive.read('report_summary.json'))
        focus = json.loads(archive.read('focused_decomposition.json'))
        assert projected['mutation_policy'] == 'exclude'
        assert stored['global_scores'] != projected['global_scores']
        assert focus['selection_delta'] == 4
        assert 'display_projection.npz' in archive.namelist()


def test_unknown_identities_are_not_imputed_as_matches_or_excluded(saved):
    (saved / 'residue_identities.json').unlink()
    report, arrays, _ = load_interpretation(saved, mutation_policy='exclude')
    assert report['identity_qc']['mutated_keys'] == []
    assert report['identity_qc']['states'][0]['unknown'] == 3
    assert report['common_nodes'] == 3
    with pytest.raises(ValueError):
        load_interpretation(saved, mutation_policy='guess')


def test_identity_snapshot_checksum_is_enforced(saved):
    report = json.loads((saved / 'report_summary.json').read_text())
    report['metadata']['residue_identity_sha256'] = 'incorrect'
    (saved / 'report_summary.json').write_text(json.dumps(report))
    with pytest.raises(ValueError, match='provenance'):
        load_interpretation(saved)


def test_raw_projection_separates_paired_changes_from_unmatched_observations(saved):
    with np.load(saved / 'analysis.npz') as archive:
        old = dict(archive)
    stored = json.loads((saved / 'report_summary.json').read_text())
    report, arrays = aggregate_report(old['term_contributions'], old['residue_keys'].tolist(), old['edges'],
                                     stored['states'], stored['selections'], support_mode='raw')
    report['metadata'] = stored['metadata']
    (saved / 'report_summary.json').write_text(json.dumps(report))
    np.savez_compressed(saved / 'analysis.npz', **arrays)
    view = load_interpretation(saved)
    detail = report_drilldown(saved, 's0', 's1', '_global', interpretation=view)
    assert detail['selection_delta'] == 7
    assert detail['paired_delta'] == -1
    assert detail['unmatched_delta'] == 8
    assert detail['balance']['net'] == -1
    assert view[0]['local_similarity']['term_count'] == 4  # still fixed ALL-state common support
