/* Writes the Python for Data end-of-unit test pools and quiz bank.
 *
 * Both courses number their units from 1, so these live under a data/ folder
 * of their own. Foundations keeps its flat paths: every stored result and
 * every teacher-assigned quiz is keyed off them, and moving them buys symmetry
 * and nothing else. unit-test-page.js and quiz-bank.js make the same split.
 */
const fs = require('fs');
const path = require('path');

const MCQ = require('./data-unit-tests-content.cjs');      // the first pools, now retired
const { UNITS: POOL } = require('./data-unit-tests-pool.cjs');
const FRQ = require('./data-unit-tests-frq.cjs');
const { MORE: MORE_FRQ, EXTRA_CASES } = require('./data-unit-tests-frq-more.cjs');

/* The right answer goes to slot (i + unit) mod 4, so across a unit's pool each
   slot holds it about equally often. The first pools had it in slot 2 on
   almost every question. A question whose choices end in "All of these" keeps
   its order: that choice reads wrongly anywhere but last. */
function placeAnswer(choices, answer, target) {
  if (choices.some((c) => /^(all|none) of these/i.test(c))) return { choices, answer };
  const right = choices[answer];
  const rest = choices.filter((_, i) => i !== answer);
  const slot = target % choices.length;
  return { choices: rest.slice(0, slot).concat([right], rest.slice(slot)), answer: slot };
}

/* The live pool. Ids carry on from the retired ones (which run to m14), so a
   stored paper's ids never come to mean a different question. */
function livePool(n, firstNumber) {
  const unit = POOL[n];
  const items = unit.recall.map((q) => ({ prompt: q[0], choices: q[1], answer: q[2], explain: q[3] }))
    .concat(unit.code.map((q) => ({ prompt: q[0], code: q[1], choices: q[2], answer: q[3], explain: q[4] })));
  return items.map((q, i) => {
    const placed = placeAnswer(q.choices, q.answer, i + n);
    const out = { id: `u${n}d-m${String(firstNumber + i).padStart(2, '0')}`, prompt: q.prompt };
    if (q.code) out.code = q.code;
    return Object.assign(out, { choices: placed.choices, answer: placed.answer, explain: q.explain, kind: 'mcq' });
  });
}

const ROOT = process.cwd();
const UNITS = 10;

function write(rel, value) {
  const full = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

let files = 0;
const seen = new Set();

for (let n = 1; n <= UNITS; n++) {
  const retired = (MCQ[`UNIT_${n}`] || []).map((q) => Object.assign({}, q, { retired: true }));
  const live = livePool(n, retired.length + 1);
  const mcq = retired.concat(live);
  const frq = (FRQ[n] || []).map((f) => Object.assign({}, f, {
    cases: f.cases.concat(EXTRA_CASES[f.id] || []),
  })).concat(MORE_FRQ[n] || []);
  if (!live.length || !frq.length) throw new Error(`unit ${n} has no questions`);

  // The paper draws ten. Twice that keeps a retake from being mostly the
  // same paper, and three problems keep it from being the same problem.
  if (live.length < 20) throw new Error(`unit ${n} live pool is ${live.length}, under 20`);
  if (frq.length < 3) throw new Error(`unit ${n} has ${frq.length} free-response problems, under 3`);

  for (const q of mcq.concat(frq)) {
    if (seen.has(q.id)) throw new Error(`duplicate question id ${q.id}`);
    seen.add(q.id);
  }

  write(`assets/data/unit-tests/data/unit-${n}-mcq.json`, mcq);
  write(`assets/data/unit-tests/data/unit-${n}-frq.json`, frq);

  /* The quiz bank a teacher picks from. Foundations keeps a separate pool of
     extra questions here; for this course the unit-test pool is the bank, so
     the file is an empty list rather than a second copy that can drift out of
     step with the one above. quiz-bank.js merges the two. */
  write(`assets/data/quiz-bank/data/unit-${n}.json`, []);
  files += 3;
}

console.log(`wrote ${files} files, ${seen.size} questions across ${UNITS} units`);
