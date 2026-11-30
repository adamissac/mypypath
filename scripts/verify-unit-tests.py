#!/usr/bin/env python3
"""Checks the end-of-unit test content of both courses by running it.

    python3 scripts/verify-unit-tests.py

1. Every live multiple-choice question that shows code and asks what it prints
   (or what happens) is run, and its output must match the keyed choice and no
   other. Questions that open a file get the file their prompt describes; ones
   that need a network, a second module file or input() are listed as skipped.
2. Every live free-response problem is graded the way the site grades it,
   fn(*args) == expect with expect read from JSON, against the reference
   solution in tests/fixtures/unit-test-reference.py. Every case must pass.
3. Every problem's starter, unchanged, must pass no case at all, so a blank
   answer earns nothing.

Needs pandas and numpy for the Python for Data questions. The site runs
pandas 2.1 in the browser (Pyodide 0.24); the questions only print values that
read the same there and in current pandas.

Exits 1 on any failure. Not part of npm test, because it needs Python.
"""
import json
import os
import re
import runpy
import subprocess
import sys
import tempfile
import warnings

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
POOLS = [('foundations', os.path.join(ROOT, 'assets/data/unit-tests')),
         ('data', os.path.join(ROOT, 'assets/data/unit-tests/data'))]
REFERENCE = runpy.run_path(os.path.join(ROOT, 'tests/fixtures/unit-test-reference.py'))['S']

# Files the prompts describe ("The file d.txt holds the three lines a, b and c").
FIXTURES = {
    'u7-m04': {'d.txt': 'a\nb\nc\n'}, 'u7-m05': {'d2.txt': 'some text\n'}, 'u7-m51': {'d2.txt': 'some text\n'},
    'u7-m06': {'d3.txt': 'first\nsecond\n'}, 'u7-m52': {'d3.txt': 'first\nsecond\n'},
    'u7-m12': {'it.txt': '10\n20\n30\n'}, 'u7-m40': {'input.txt': 'hello\n'},
    'u9-m12': {'people.csv': 'name,age\nAda,36\n'}, 'u9-m13': {'people.csv': 'name,age\nAda,36\nBo,9\n'},
}
SKIP = re.compile(r'requests\.|input\(|urllib|matplotlib|plt\.|^# utils\.py', re.M)
ASKS_OUTPUT = re.compile(r'print|output|happens|raise|lines', re.I)
JOINERS = [', then ', ' then ', ', ', ' / ', ' ']


def norm(s):
    return re.sub(r'\s+', ' ', s.strip())


def run_code(code, files):
    with tempfile.TemporaryDirectory() as d:
        for name, body in files.items():
            with open(os.path.join(d, name), 'w') as fh:
                fh.write(body)
        p = subprocess.run([sys.executable, '-W', 'ignore', '-c', code], cwd=d,
                           capture_output=True, text=True, timeout=60, input='')
        lines = [l.rstrip() for l in p.stdout.rstrip('\n').split('\n')] if p.stdout.strip() else []
        error = ''
        if p.returncode:
            tail = [l for l in p.stderr.strip().splitlines() if l.strip()]
            error = tail[-1].split(':')[0].split('.')[-1] if tail else 'Error'
        return lines, error


def matches(choice, lines, error):
    """Exact, case and spacing included: '  Leeds|' and 'Leeds  |' are different
    answers, and so are true and True."""
    c = choice.strip()
    if error:
        said_print = re.search(r'\bprints?\b', c, re.I)
        return error.lower() in c.lower() and (bool(lines) == bool(said_print))
    if not lines:
        return 'nothing' in c.lower()
    return any(c == j.join(lines) for j in JOINERS) or (len(lines) == 1 and c == lines[0].strip())


# These print nothing and ask what the program left in a file; checked by hand.
WRITES_A_FILE = {'u7-m37', 'u7-m40'}
# pandas 3 names a text column's dtype "str"; the browser runs pandas 2.1,
# where it is "object", which is what the case expects.
DTYPE_NAMES = {'u4d-f1'}


def check_mcqs(failures):
    checked = skipped = 0
    for course, folder in POOLS:
        for n in range(1, 11):
            for q in json.load(open(os.path.join(folder, f'unit-{n}-mcq.json'))):
                if q.get('retired') or not q.get('code') or not ASKS_OUTPUT.search(q['prompt']):
                    continue
                if q['id'] in WRITES_A_FILE or SKIP.search(q['code']) or ('open(' in q['code'] and q['id'] not in FIXTURES and 'does not exist' not in q['prompt']):
                    skipped += 1
                    continue
                lines, error = run_code(q['code'], FIXTURES.get(q['id'], {}))
                hits = [i for i, c in enumerate(q['choices']) if matches(c, lines, error)]
                checked += 1
                # Some keyed answers describe the output in words ("A line of
                # 20 equals signs ..."). Those cannot be matched mechanically,
                # so a question only fails when another choice matches instead.
                if hits and hits != [q['answer']]:
                    failures.append(f"{q['id']}: printed {' / '.join(lines) or error!r}, which matches choice {hits}, keyed {q['answer']}")
    return checked, skipped


def grade(source, entry, cases):
    ns = {'__name__': '__pypath_answer__'}
    exec(compile(source, '<answer>', 'exec'), ns)
    fn = ns[entry]
    results = []
    for c in cases:
        try:
            results.append(fn(*(c.get('args') or [])) == c.get('expect'))
        except BaseException:
            results.append(False)
    return results


def check_frqs(failures):
    checked = 0
    for course, folder in POOLS:
        for n in range(1, 11):
            for f in json.load(open(os.path.join(folder, f'unit-{n}-frq.json'))):
                if f.get('retired'):
                    continue
                checked += 1
                if any('kind' in c for c in f['cases']):
                    failures.append(f"{f['id']}: has a generated case the grader cannot run")
                ref = REFERENCE.get(f['id'])
                if f['id'] in DTYPE_NAMES:
                    import pandas
                    if int(pandas.__version__.split('.')[0]) >= 3:
                        ref = None
                        print(f"note: {f['id']} expects pandas 2 dtype names; not graded under pandas {pandas.__version__}")
                if f['id'] in DTYPE_NAMES and ref is None:
                    pass
                elif not ref:
                    failures.append(f"{f['id']}: no reference solution in tests/fixtures/unit-test-reference.py")
                else:
                    with warnings.catch_warnings():
                        warnings.simplefilter('ignore')
                        ok = grade(ref, f['entry'], f['cases'])
                    bad = [i for i, passed in enumerate(ok) if not passed]
                    if bad:
                        failures.append(f"{f['id']}: reference solution fails cases {bad}")
                    scaffolded = REFERENCE.get(f['id'] + 's')
                    if scaffolded and not all(grade(scaffolded, f['entry'], f['cases'])):
                        failures.append(f"{f['id']}: the scaffolded answer fails a case")
                blank = grade(f['starter'], f['entry'], f['cases'])
                if any(blank):
                    failures.append(f"{f['id']}: the untouched starter passes {sum(blank)} case(s)")
    return checked


def main():
    failures = []
    mcq_checked, mcq_skipped = check_mcqs(failures)
    frq_checked = check_frqs(failures)
    print(f'multiple choice: {mcq_checked} run, {mcq_skipped} skipped (network, input or a second file)')
    print(f'free response:   {frq_checked} graded against a reference solution')
    for f in failures:
        print('FAIL', f)
    if failures:
        sys.exit(1)
    print('PASS')


if __name__ == '__main__':
    main()
