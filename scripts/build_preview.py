#!/usr/bin/env python3
"""Run checks, then stage only the static files needed for the preview site."""
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'build' / 'netlify'

def main():
    subprocess.run([sys.executable, str(ROOT / 'scripts' / 'check.py')], cwd=ROOT, check=True)
    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    OUTPUT.mkdir(parents=True)
    shutil.copy2(ROOT / 'index.html', OUTPUT / 'index.html')
    for directory in ('game', 'viewer'):
        shutil.copytree(ROOT / directory, OUTPUT / directory,
                        ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
    print(f'Staged static preview at {OUTPUT}', flush=True)

if __name__ == '__main__':
    main()
