"""Run the Agency demo step for one lead and record the outcome as JSON."""
import argparse
import json
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--job', type=Path, required=True)
    parser.add_argument('--result', type=Path, required=True)
    parser.add_argument('--scripts', type=Path, required=True)
    parser.add_argument('--report', type=Path)
    parser.add_argument('--rules', type=Path)
    parser.add_argument('--create', action='store_true')
    parser.add_argument('--compile-draft', action='store_true')
    parser.add_argument('--approve', action='store_true')
    args = parser.parse_args()
    sys.path.insert(0, str(args.scripts.resolve()))
    from outreach_checks import agency
    job = json.loads(args.job.read_text(encoding='utf-8'))
    rules = json.loads(args.rules.read_text(encoding='utf-8')) if args.rules else None
    tenant, approved = agency(job, create=args.create, compile_draft=args.compile_draft,
                              approve=args.approve, rules=rules, report_path=args.report)
    args.result.parent.mkdir(parents=True, exist_ok=True)
    args.result.write_text(json.dumps({'tenant': tenant, 'approved': bool(approved)}),
                           encoding='utf-8')
    print(json.dumps({'tenant': tenant, 'approved': bool(approved)}), flush=True)


if __name__ == '__main__':
    main()
