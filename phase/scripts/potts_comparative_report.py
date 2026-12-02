"""Build the same comparative structural report as the webserver, offline."""
import argparse
import json
import os
from pathlib import Path


def interactive_config(context):
    def choose(label, rows, key, multiple=False):
        print(label)
        for i, row in enumerate(rows, 1):
            print(f"  [{i}] {row['name']}")
        values = [int(v.strip()) - 1 for v in input('Select numbers, comma separated: ' if multiple else 'Select number: ').split(',') if v.strip()]
        if not values or len(set(values)) != len(values) or any(v < 0 or v >= len(rows) for v in values) or (not multiple and len(values) != 1):
            raise ValueError('Choose valid, distinct menu numbers.')
        return [rows[v][key] for v in values] if multiple else rows[values[0]][key]
    states = choose('Select mapped PDB-only states:', [s for s in context['states'] if s['n_frames'] == 1 and s['mapping_ready']], 'state_id', True)
    if len(states) < 2:
        raise ValueError('Select at least two states.')
    a = choose('Model A:', context['models'], 'model_id')
    b = choose('Model B:', context['models'], 'model_id')
    selections = choose('Saved residue selections:', context['selections'], 'selection_id', True)
    return dict(state_ids=states, axis={'model_a_id': a, 'model_b_id': b}, selection_ids=selections,
                support_mode=input('Score support (common_support/raw) [common_support]: ').strip() or 'common_support',
                term_mode=input('Terms (both/nodes/edges) [both]: ').strip() or 'both')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', default=os.getenv('PHASE_DATA_ROOT', 'data'))
    parser.add_argument('--project-id', required=True)
    parser.add_argument('--system-id', required=True)
    parser.add_argument('--cluster-id', required=True)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--config', help='JSON: state_ids, axis, selection_ids, support_mode and term_mode (optional)')
    group.add_argument('--interactive', action='store_true')
    group.add_argument('--analysis-id', help='Export an existing report without recomputing it')
    parser.add_argument('--export', help='Write report ZIP to this path')
    parser.add_argument('--source-state', help='Optional focused export: source state ID')
    parser.add_argument('--destination-state', help='Optional focused export: destination state ID')
    parser.add_argument('--selection-id', help='Optional focused export: saved report selection ID')
    parser.add_argument('--progress', action='store_true')
    args = parser.parse_args(argv)
    root = Path(args.root).expanduser().resolve()
    os.environ['PHASE_DATA_ROOT'] = str(root)
    from phase.services.project_store import ProjectStore
    from phase.potts.comparative_report import report_context, build_comparative_report, report_directory, export_report
    store = ProjectStore(root / 'projects')
    if args.analysis_id and not args.export:
        parser.error('--analysis-id requires --export')
    focus = (args.source_state, args.destination_state, args.selection_id)
    if any(focus) and (not all(focus) or not args.export):
        parser.error('Focused exports require --export, --source-state, --destination-state and --selection-id')
    def save_export(identifier):
        directory = report_directory(store, args.project_id, args.system_id, args.cluster_id, identifier)
        path = export_report(directory, Path(args.export).expanduser(), state_a_id=args.source_state,
                             state_b_id=args.destination_state, selection_id=args.selection_id)
        print(f'Report exported to {path}')
    if args.analysis_id:
        save_export(args.analysis_id)
        return 0
    params = interactive_config(report_context(store, args.project_id, args.system_id, args.cluster_id)) if args.interactive else json.loads(Path(args.config).read_text())
    def progress(message, current, total):
        if args.progress:
            print(f'[comparative_report] {current}/{total}: {message}')
    result = build_comparative_report(args.project_id, args.system_id, args.cluster_id,
                                       store=store, progress_callback=progress, **params)
    print(json.dumps(result, indent=2))
    if args.export:
        save_export(result['analysis_id'])
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
