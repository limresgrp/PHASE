"""Discover label-associated candidates from persisted PHASE benchmarks/reports."""
import argparse
import json
import os
from pathlib import Path


def interactive_config(context):
    def choose(title, rows, multiple=False):
        print(title)
        for i, row in enumerate(rows, 1):
            print(f"  [{i}] {row['name']}")
        values = [int(v.strip()) - 1 for v in input('Select numbers, comma separated: ' if multiple else 'Select number: ').split(',') if v.strip()]
        if not values or len(set(values)) != len(values) or any(i < 0 or i >= len(rows) for i in values) or not multiple and len(values) != 1:
            raise ValueError('Choose valid, distinct menu numbers.')
        return [rows[i] for i in values] if multiple else rows[values[0]]
    sources = choose('Choose persisted PHASE axes (no fitting or energy recomputation):', context['sources'], True)
    from types import SimpleNamespace
    from phase.services.state_labels import resolve_pair
    catalog = [dict(name=label) for label in context.get('label_catalog', [])]
    if len(catalog) < 2:
        raise ValueError('Add labels on System > States first (at least two different labels).')
    pair = [choose('Choose label A:', catalog)['name'], choose('Choose label B:', catalog)['name']]
    policy = 'exclude' if input('Explicitly exclude states carrying both labels? (y/N): ').strip().lower() == 'y' else 'error'
    system = SimpleNamespace(states={s['state_id']: SimpleNamespace(**s) for s in context['states']}, label_catalog=context['label_catalog'])
    snapshot = resolve_pair(system, pair, policy)
    selected = [s for s in context['states'] if s['state_id'] in snapshot['state_ids']]
    if len(selected) > 500 or any(sum(value == label for value in snapshot['labels'].values()) < 3 for label in pair):
        raise ValueError('Choose 6–500 states with at least three per selected label.')
    missing = [s['name'] for s in selected if any(s['state_id'] not in source['state_ids'] for source in sources)]
    if missing:
        raise ValueError('Update source analyses first; missing labelled states: ' + ', '.join(missing))
    for label in pair:
        print(f"{label}: " + ', '.join(s['name'] for s in selected if snapshot['labels'][s['state_id']] == label))
    contexts = groups = None
    if input('Supply matched contexts and independent CV groups? (y/N): ').strip().lower() == 'y':
        contexts = {state['state_id']: input(f"Matched context for {state['name']} (same ligand/construct, etc.): ").strip() for state in selected}
        groups = {state['state_id']: input(f"Independent CV group for {state['name']}: ").strip() for state in selected}
    return dict(sources=[{key: source[key] for key in ['analysis_type', 'analysis_id', 'axis_index']} for source in sources],
        state_label_pair=pair, state_label_snapshot=snapshot, overlap_policy=policy,
        permutations=int(input('Permutation budget [5000]: ').strip() or 5000),
        stability_repeats=int(input('Descriptive stability repeats (0 disables) [200]: ').strip() or 200),
        seed=int(input('Random seed [0]: ').strip() or 0), contexts=contexts, cv_groups=groups,
        restrict_permutations=bool(contexts) and input('Restrict permutations within contexts? (y/N): ').strip().lower() == 'y',
        support_mode=input('Support (common_support/raw) [common_support]: ').strip() or 'common_support',
        term_mode=input('Terms (both/nodes/edges) [both]: ').strip() or 'both')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', default=os.getenv('PHASE_DATA_ROOT', 'data'))
    for option in ['project-id', 'system-id', 'cluster-id']:
        parser.add_argument(f'--{option}', required=True)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--config', help='JSON configuration; see docs/label_candidate_discovery.md')
    group.add_argument('--interactive', action='store_true')
    parser.add_argument('--progress', action='store_true')
    parser.add_argument('--export', help='Optional ZIP destination')
    args = parser.parse_args(argv)
    root = Path(args.root).expanduser().resolve(); os.environ['PHASE_DATA_ROOT'] = str(root)
    from phase.services.project_store import ProjectStore
    from phase.workflows.label_candidates import context, build, analysis_directory, export
    store = ProjectStore(root / 'projects')
    params = interactive_config(context(store, args.project_id, args.system_id, args.cluster_id)) if args.interactive else json.loads(Path(args.config).read_text())
    def progress(message, current, total):
        if args.progress:
            print(f'[label_candidates] {current}/{total}: {message}', flush=True)
    result = build(store, args.project_id, args.system_id, args.cluster_id, progress_callback=progress, **params)
    print(json.dumps(result, indent=2))
    if args.export:
        export(analysis_directory(store, args.project_id, args.system_id, args.cluster_id, result['analysis_id']), Path(args.export).expanduser())
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
