import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

/* The end-of-unit tests have to be fair before they can be hard: a paper a
 * student can pass by answering B throughout, or by picking the longest
 * choice, measures nothing, and a free-response case no correct answer can
 * pass costs marks for nothing. These are the structural rules; running the
 * content (answer keys, every free-response case) is
 * scripts/verify-unit-tests.py, which needs Python. */

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const COURSES = [
  ['Foundations', 'assets/data/unit-tests'],
  ['Python for Data', 'assets/data/unit-tests/data'],
];
const live = (list) => list.filter((q) => !q.retired);

function giveaway(q) {
  const lengths = q.choices.map((c) => c.length);
  const right = lengths[q.answer];
  const longestOther = Math.max(...lengths.filter((_, i) => i !== q.answer));
  return right >= 1.6 * longestOther && right - longestOther > 12;
}

for (const [course, dir] of COURSES) {
  describe(`${course} unit tests`, () => {
    for (let n = 1; n <= 10; n++) {
      const mcq = read(`${dir}/unit-${n}-mcq.json`);
      const frq = read(`${dir}/unit-${n}-frq.json`);
      const pool = live(mcq);

      it(`unit ${n}: the right answer is not parked in one slot`, () => {
        // The Data pools had it in slot 2 on almost every question.
        const counts = [0, 0, 0, 0];
        for (const q of pool) counts[q.answer] += 1;
        expect(Math.max(...counts) / pool.length, JSON.stringify(counts)).toBeLessThanOrEqual(0.4);
      });

      it(`unit ${n}: the right answer is not given away by being the longest choice`, () => {
        const tells = pool.filter(giveaway).map((q) => q.id);
        expect(tells.length / pool.length, tells.join(' ')).toBeLessThanOrEqual(0.05);
      });

      it(`unit ${n}: a retake draws from enough questions to be a different paper`, () => {
        expect(pool.length).toBeGreaterThanOrEqual(20);
        expect(live(frq).length).toBeGreaterThanOrEqual(3);
      });

      it(`unit ${n}: every free-response case is one the grader can run`, () => {
        // u1-f1..f3 carried {kind: "generated"} cases the grader passed
        // straight to the student's function, failing every correct answer.
        for (const f of live(frq)) {
          for (const c of f.cases) {
            expect(c.kind, f.id).toBeUndefined();
            expect(Array.isArray(c.args), f.id).toBe(true);
            expect('expect' in c, f.id).toBe(true);
          }
          expect(f.cases.some((c) => c.hidden), `${f.id} has no hidden case`).toBe(true);
        }
      });

      it(`unit ${n}: ids are unique, retired ones included`, () => {
        const ids = mcq.map((q) => q.id).concat(frq.map((f) => f.id));
        expect(new Set(ids).size).toBe(ids.length);
      });
    }
  });
}

describe('Foundations units 1 and 2 come before functions', () => {
  // def and return are first taught in Unit 3. The starter writes the function
  // and its return line; the student only sets result.
  for (const n of [1, 2]) {
    it(`unit ${n}: every starter already returns result`, () => {
      for (const f of live(read(`assets/data/unit-tests/unit-${n}-frq.json`))) {
        expect(f.starter, f.id).toMatch(/\n    return result\n$/);
        expect(f.starter, f.id).toMatch(/result = None/);
        expect(f.prompt, f.id).toMatch(/return result/);
      }
    });
  }
});

describe('retired questions', () => {
  it('stay in their files so an old paper can still be reviewed', () => {
    const retired = read('assets/data/unit-tests/unit-5-mcq.json').filter((q) => q.retired);
    expect(retired.map((q) => q.id)).toEqual(expect.arrayContaining(['u5-m11', 'u5-m14', 'u5-m36']));
  });

  it('are never drawn for a new paper', async () => {
    await import('../assets/js/unit-test.js');
    const T = globalThis.window ? window.PyPathUnitTest : globalThis.PyPathUnitTest;
    const pool = [{ id: 'a' }, { id: 'b', retired: true }, { id: 'c' }];
    for (let i = 0; i < 50; i++) {
      expect(T.pickQuestions(pool, 3).map((q) => q.id).sort()).toEqual(['a', 'c']);
    }
  });

  it('are not offered in the quiz builder but still resolve for a saved quiz', () => {
    const src = fs.readFileSync('assets/js/quiz-bank.js', 'utf8');
    expect(src).toMatch(/function live\(bank\)/);
    expect(fs.readFileSync('assets/js/classroom-dashboard.js', 'utf8')).toMatch(/quizBank = BANK\.live\(await BANK\.load\(unit\)\)/);
  });
});

describe('a case that depends on the pandas the browser runs', () => {
  it('u4d-f1 expects pandas 2 dtype names, and the site pins Pyodide 0.24 (pandas 2.1)', () => {
    // pandas 3 calls a text column "str". Upgrading Pyodide means changing
    // this problem's cases in scripts/data-unit-tests-frq.cjs too.
    expect(fs.readFileSync('assets/js/pyodide-loader.js', 'utf8')).toMatch(/pyodide\/v0\.24\./);
    const f = read('assets/data/unit-tests/data/unit-4-frq.json').find((x) => x.id === 'u4d-f1');
    expect(JSON.stringify(f.cases)).toMatch(/"object"/);
  });
});
