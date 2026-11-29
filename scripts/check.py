#!/usr/bin/env python3
"""Run all repository Python and standalone Node regression tests."""
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]

def run(command):
    print('+', ' '.join(map(str, command)), flush=True)
    subprocess.run(command, cwd=ROOT, check=True)

def main():
    run([sys.executable, '-m', 'unittest', 'discover', '-s', 'tests', '-v'])
    # browser_preview.cjs requires a built site and Playwright, and is run in
    # CI separately rather than during a Netlify build.
    tests = sorted(p for p in (ROOT / 'tests').glob('*.cjs') if p.name != 'browser_preview.cjs')
    if not tests:
        raise RuntimeError('No Node regression tests found')
    for test in tests:
        run(['node', str(test.relative_to(ROOT))])
    for source in sorted((ROOT / 'game').glob('*.js')):
        run(['node', '--check', str(source.relative_to(ROOT))])

if __name__ == '__main__':
    main()
