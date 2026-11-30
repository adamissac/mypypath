/* PyPath — renders the teacher dashboard from the classroom event log.
 *
 * All of the judgement lives in classroom-core.js; this file reads Firestore
 * and paints the result. Keeping the split means the rules can be argued with
 * in a test rather than through the DOM.
 */
import { currentUser } from '/assets/js/auth.js';
import { readProfile } from '/assets/js/class-join.js';
import { readSummary, eventsFromSummary } from '/assets/js/roster-summary.js';
import {
  classesFor, createClass, readRoster, readEvents, readOverrides, addCoTeacher, removeCoTeacher,
  setArchived, purgeArchivedClass, createAssignment, readAssignments,
  deleteAssignment, setLockPolicy, watchRoster, readCertificates,
  setCertificateDecision, setShowSolutions, setMaxTestAttempts,
  refreshAssignmentUnlocks, setTestGate, updateAssignment, readQuizAttempts,
} from '/assets/js/classroom-store.js';

const CORE = window.PyPathClassroom;
const ROLES = window.PyPathRoles;
const CURRICULUM = window.PyPathCurriculum;

let manifest = null;
let classes = [];
let activeClassId = null;
let students = [];
let scope = 'units';
let scopeUnit = 1;
let sortBy = 'name';
/* Which of the two progress views is on screen, and how the roster is ordered.
   Separate from `sortBy`, which belongs to the unit grid: the roster sorts on
   columns the grid does not have, and making one control drive both would mean
   a teacher who sorted the roster by "last active" finding their grid
   rearranged when they switched to it. */
let view = 'roster';
let rosterSort = { key: 'name', dir: 1 };
let assignments = [];
let scopeAssignment = null;
let unwatchRoster = null;
let certificates = {};
const deciding = new Set();

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

/* CSV / xlsx / digest are click-only. Loading the writers on every dashboard
 * open put 30KB on the critical path of a page already over budget. */
let exportReady = null;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Failed to load ' + src));
    document.head.appendChild(s);
  });
}
function ensureExport() {
  if (window.PyPathExport) return Promise.resolve();
  if (!exportReady) {
    exportReady = loadScript('/assets/js/xlsx-writer.js')
      .then(() => loadScript('/assets/js/classroom-export.js'));
  }
  return exportReady;
}

function show(node, visible) {
  if (node) node.hidden = !visible;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/* Lesson titles come from the generated manifest, so a dashboard row says
   "Your First Program" rather than a URL. */
async function loadManifest() {
  if (manifest) return manifest;
  try {
    const res = await fetch('/assets/data/curriculum.json');
    manifest = res.ok ? await res.json() : { lessons: [] };
  } catch (e) {
    manifest = { lessons: [] };
  }
  return manifest;
}

function lessonTitles() {
  const out = {};
  for (const lesson of (manifest && manifest.lessons) || []) out[lesson.path] = lesson.title;
  return out;
}

function lessonsByUnit() {
  const out = {};
  for (const lesson of (manifest && manifest.lessons) || []) {
    (out[lesson.unit] = out[lesson.unit] || []).push(lesson.path);
  }
  return out;
}

/* --------------------------------------------------------------- loading */

async function loadClassData(classId) {
  const roster = await readRoster(classId);
  // One query for the whole class. Certificates are keyed by teacherUid (the
  // flat roster plus certificateApprovals), not by class seat.
  const user = currentUser();
  certificates = user ? await readCertificates(user.uid).catch(() => ({})) : {};
  /* One student at a time rather than one query: the rules scope reads to a
     single student's subcollection, which is the same property that stops a
     teacher reading a class they do not own.

     NO MIRROR READ HERE, and its absence is the point. This used to fetch
     readMirror(classId, uid) for every student on every load. Nothing on this
     page ever read it. The progress mirror is consumed by exactly one thing,
     student-detail.js's drill-down, and that builds its own `student` with its
     own reads when a teacher opens it -- it never looked at the copy this
     function was assembling.

     It was not a cheap mistake. readMirror is an UNBOUNDED getDocs over a
     collection that grows with every syncable progress key a student writes
     across ~80 lessons, so the dashboard was paying an unbounded per-student
     query, on every load, to populate a field with no readers, for a panel the
     teacher had not opened. Against a Spark budget of 50,000 document reads
     per day for the entire project, that is the kind of waste that takes the
     site down for everybody rather than making one page slow. */
  return Promise.all(
    roster.map(async (row) => ({
      uid: row.uid,
      displayName: row.displayName || row.uid,
      joinedAt: CORE.toMillis(row.joinedAt),
      lastActiveAt: CORE.toMillis(row.lastActiveAt),
      ...(await progressFor(classId, row.uid)),
      /* One more read per student, and it is worth stating why that is
         acceptable right after a commit that spent real effort getting to one.
         An override is the mechanism a student's legal accommodation is
         expressed through; a dashboard that skipped reading them to save a
         read would show a 504 student as late on work they were given until
         Friday to do. 2 reads per student is still 40x better than 82. */
      overrides: await readOverrides(classId, row.uid).catch(() => []),
      certificate: certificates[row.uid] || {},
    }))
  );
}

/* One read per student, or five hundred.
 *
 * The summary is a single document holding what this page renders, maintained
 * by the student as they work (roster-summary.js). Expanded back into a
 * canonical event log so that every derivation on this page -- the grid, the
 * percentages, assignment lateness, the attention table -- runs through
 * exactly the same classroom-core.js functions it always did, rather than
 * through a second implementation that would have to be kept in agreement
 * forever. tests/roster-summary.test.js asserts the canonical log answers
 * every one of those functions identically to the real one.
 *
 * THE FALLBACK IS MISSING-ONLY, NEVER STALENESS-BASED, and that is a decision
 * rather than an omission. A summary that exists but looks old is still the
 * student's own account of themselves, and quietly re-reading five hundred
 * events because a timestamp looked stale would reintroduce the entire cost on
 * exactly the classes that have the most data -- the ones this is for.
 *
 * A student with no summary yet -- enrolled but not back since the feature
 * shipped, and not caught by scripts/backfill-roster-summaries.mjs -- costs
 * what they always did, for that one student, and the page is unchanged. So
 * the rollout has no flag day.
 */
async function progressFor(classId, uid) {
  let summary = null;
  try {
    summary = await readSummary(classId, uid);
  } catch (e) {
    // A summary that cannot be read is treated as one that is not there. The
    // fallback below is correct, merely expensive, and a dashboard that failed
    // closed here would show a working student as having done nothing.
  }
  if (summary) return { events: eventsFromSummary(summary), fromSummary: true };
  return {
    events: await readEvents(classId, uid, 500).catch(() => []),
    fromSummary: false,
  };
}

/* ---------------------------------------------------------- live roster */

/* Who is in the room, kept current while the page sits open.
 *
 * A teacher reads the join code out and watches for names. Before this the
 * names arrived on the next page load, so a join that had worked perfectly
 * looked like one that had failed, and the obvious next move -- read the code
 * out again -- was the wrong one.
 *
 * The snapshot carries roster rows and nothing else. It deliberately does not
 * re-run loadClassData: that is one event-log read plus one mirror read per
 * student, and paying for the whole class every time one person joins would
 * turn a class of thirty arriving at the start of a lesson into nine hundred
 * reads. So a snapshot merges names in and leaves progress alone.
 *
 * A student who appears this way is marked `pending`: their roster row is
 * known and their progress is not loaded yet. That is not the same fact as
 * "has done nothing", and the grid says so rather than showing them a row of
 * zeroes it cannot vouch for. The real numbers arrive on the next full load.
 */
function mergeRoster(rows) {
  const known = new Map(students.map((s) => [s.uid, s]));
  // Rebuilt from the snapshot rather than patched, so a student who left is
  // gone by virtue of not being in it.
  students = rows.map((row) => {
    const existing = known.get(row.uid);
    if (existing) {
      existing.displayName = row.displayName || existing.displayName;
      existing.joinedAt = CORE.toMillis(row.joinedAt);
      existing.lastActiveAt = CORE.toMillis(row.lastActiveAt);
      existing.certificate = certificates[row.uid] || existing.certificate || {};
      return existing;
    }
    return {
      uid: row.uid,
      displayName: row.displayName || row.uid,
      joinedAt: CORE.toMillis(row.joinedAt),
      lastActiveAt: CORE.toMillis(row.lastActiveAt),
      events: [],
      certificate: certificates[row.uid] || {},
      pending: true,
    };
  });
}

/* Only the views a roster change can actually alter. Assignments, unit access,
   the switcher and the co-teacher list are all untouched by someone joining,
   and repainting them would rebuild half the page to add one row. */
function paintRosterViews() {
  paintAttention();
  paintRoster();
  paintStudentPicker();
  paintGrid();
  paintSummary();
  paintCertificates();
}

function stopWatchingRoster() {
  if (unwatchRoster) unwatchRoster();
  unwatchRoster = null;
}

function watchActiveRoster(classId) {
  stopWatchingRoster();
  if (!classId) return;
  unwatchRoster = watchRoster(classId, (rows) => {
    // A listener torn down mid-flight can still deliver once. Painting that
    // into the class the teacher has just switched to would show them the
    // previous class's roster under the current class's name.
    if (classId !== activeClassId) return;
    mergeRoster(rows);
    paintRosterViews();
  });
}

// A listener outlives the page otherwise, and a bfcache restore would then
// hold two.
window.addEventListener('pagehide', stopWatchingRoster);

/* A shut fold prints as its heading and nothing else, so the paper copy would
   be whichever sections happened to be open when someone hit print. The
   printout is the dashboard, not a snapshot of its UI state.

   Done here rather than in the stylesheet because a details element hides its
   content through the user agent stylesheet, and overriding that in CSS needs
   !important -- which classroom.css does not use and has a test saying so.
   Only folds this reopens are restored, so one a teacher had already opened
   stays open afterwards. */
let reopened = [];
window.addEventListener('beforeprint', () => {
  reopened = $$('.cr-fold:not([open])');
  reopened.forEach((fold) => { fold.open = true; });
});
window.addEventListener('afterprint', () => {
  reopened.forEach((fold) => { fold.open = false; });
  reopened = [];
});

/* ------------------------------------------------------------ assignments */

const DAY_MS = 24 * 60 * 60 * 1000;

/* The words a teacher reads, in one place, so the list, the grid and the
   student page cannot describe the same state three different ways. */
const ASSIGN_LABEL = {
  'done-on-time': 'On time',
  'done-late': 'Late',
  'not-due': 'Not due yet',
  overdue: 'Overdue',
  expired: 'Records expired',
};

/* Every mark carries a character as well as a colour, for the same reason the
   mastery grid does: a department printout is always greyscale. */
const ASSIGN_MARK = { 'done-late': '~', overdue: '!' };

function assignOptions() {
  return { now: Date.now(), lessonsByUnit: lessonsByUnit(), lessonTitles: lessonTitles() };
}

function statusFor(assignment, student) {
  // The student's own overrides travel with the options, so an extension
  // applies to the one student who was granted it and to nobody else.
  return CORE.assignmentStatus(assignment, student.events, {
    ...assignOptions(),
    overrides: student.overrides || [],
  });
}

/* The active class's zone, or '' for a class that predates the field -- which
   falls back to the reader's zone, exactly as it behaves today. Deliberately
   not defaulted to the current teacher's zone: that would silently reinterpret
   the due dates of every existing class, moving deadlines under students who
   are already working to them. */
function classTimezone() {
  const klass = classes.filter((c) => c.id === activeClassId)[0];
  return (klass && klass.timezone) || '';
}

/* Formatted in the CLASS's zone, so the date a teacher set and the date a
   student is shown are the same string whatever browser each of them uses.
   Without this the instant was right and the two of them still read different
   days off it. */
function shortDate(millis) {
  if (!millis) return '';
  const tz = classTimezone();
  const opts = { year: 'numeric', month: 'short', day: 'numeric' };
  if (tz) opts.timeZone = tz;
  try {
    return new Date(millis).toLocaleDateString(undefined, opts);
  } catch (e) {
    // An unrecognised zone must not cost the teacher the date entirely.
    return new Date(millis).toLocaleDateString(undefined,
      { year: 'numeric', month: 'short', day: 'numeric' });
  }
}

/* What an assignment asks for: a count first, the list behind a disclosure.
 *
 * It used to be titles joined with commas, which is fine for one lesson and
 * unreadable at four. Observed live on the deployed site, as a single run-on
 * line:
 *
 *   Writing and Running Your First Program, Set Up Your Python Environment
 *   (Python + VS Code/IDLE), Python Syntax and Indentation, Introduction to
 *   Python — What It Is and How It Runs
 *
 * A teacher scanning the Work set panel is asking "what did I set and how is it
 * going", and four full lesson titles wrapped over three lines answers neither
 * while burying the counts underneath. The count answers it; the titles are
 * still one click away for the moment the answer is "which four?".
 *
 * Returns the parts rather than a string, because the caller needs to build a
 * <details> and a joined string cannot become one. */
function requiredParts(assignment) {
  const titles = lessonTitles();
  return (assignment.units || []).map((u) => ({ kind: 'unit', label: 'Unit ' + u }))
    .concat((assignment.lessonPaths || []).map((p) => ({
      kind: 'lesson', label: titles[p] || p,
    })))
    .concat(assignment.quiz
      ? [{ kind: 'quiz', label: 'Quiz on Unit ' + (Number(assignment.quiz.unit) || 0) }]
      : []);
}

/* "2 units and 3 lessons", not "5 items". A teacher sets units and lessons as
   different kinds of thing and counts them separately in their head. */
function requiredSummary(assignment) {
  const parts = requiredParts(assignment);
  if (!parts.length) return 'Nothing set';
  const n = (kind) => parts.filter((x) => x.kind === kind).length;
  const say = (count, one, many) => count + ' ' + (count === 1 ? one : many);
  const bits = [];
  if (n('unit')) bits.push(say(n('unit'), 'unit', 'units'));
  if (n('lesson')) bits.push(say(n('lesson'), 'lesson', 'lessons'));
  if (n('quiz')) bits.push(say(n('quiz'), 'quiz', 'quizzes'));
  if (bits.length === 1) return bits[0];
  return bits.slice(0, -1).join(', ') + ' and ' + bits[bits.length - 1];
}

/* The count, with the titles behind a native <details>.
 *
 * Native rather than a custom disclosure: it is keyboard-operable, announced
 * correctly, and works with no JavaScript, none of which a div with a click
 * handler would have been without work. A single-target assignment shows its
 * one title outright -- a disclosure hiding one line is a click that buys
 * nothing. */
function requiredNode(assignment) {
  const parts = requiredParts(assignment);

  if (parts.length <= 1) {
    return el('p', 'cr-assign__what', parts.length ? parts[0].label : 'Nothing set');
  }

  const details = document.createElement('details');
  details.className = 'cr-assign__what cr-assign__what--many';
  const summary = document.createElement('summary');
  summary.className = 'cr-assign__whatsum';
  summary.textContent = requiredSummary(assignment);
  details.appendChild(summary);

  const ul = el('ul', 'cr-assign__whatlist');
  for (const part of parts) {
    ul.appendChild(el('li', 'cr-assign__whatitem is-' + part.kind, part.label));
  }
  details.appendChild(ul);
  return details;
}

function paintAssignments() {
  const list = $('[data-cr-assign-list]');
  const empty = $('[data-cr-assign-empty]');
  if (!list) return;

  list.innerHTML = '';
  show(empty, assignments.length === 0);

  for (const assignment of assignments) {
    const statuses = students.map((student) => statusFor(assignment, student));
    const counted = (state) => statuses.filter((s) => s.state === state).length;

    const item = el('li', 'cr-assign__item');
    const head = el('div', 'cr-assign__head');
    head.appendChild(el('h3', 'cr-assign__title', assignment.title));
    head.appendChild(el('p', 'cr-assign__due', 'Due ' + shortDate(CORE.toMillis(assignment.dueAt))));
    item.appendChild(head);

    item.appendChild(requiredNode(assignment));

    // Not-done past due and not-done not-yet-due are separate facts and are
    // counted separately, never rolled into one "outstanding" number.
    const tally = el('ul', 'cr-assign__tally');
    for (const state of ['done-on-time', 'done-late', 'overdue', 'not-due', 'expired']) {
      const n = counted(state);
      if (!n) continue;
      const cell = el('li', 'cr-assign__count cr-assign--' + state);
      cell.appendChild(el('span', 'cr-assign__n', String(n)));
      cell.appendChild(el('span', 'cr-assign__label', ASSIGN_LABEL[state]));
      tally.appendChild(cell);
    }
    if (!students.length) {
      tally.appendChild(el('li', 'cr-assign__count', 'No students have joined yet'));
    }
    item.appendChild(tally);

    // Named individually as well as counted: a teacher acts on a name.
    const late = students
      .map((student, i) => ({ student, status: statuses[i] }))
      .filter((row) => row.status.state === 'done-late' || row.status.state === 'overdue');
    if (late.length) {
      const who = el('p', 'cr-assign__who');
      who.textContent = late.map((row) => row.student.displayName
        + (row.status.state === 'done-late'
          ? ' (' + row.status.daysLate + ' day' + (row.status.daysLate === 1 ? '' : 's') + ' late)'
          : ' (not done)')).join(', ');
      item.appendChild(who);
    }

    const actions = el('div', 'cr-assign__actions');
    const edit = el('button', 'btn btn-ghost btn-small', 'Edit');
    edit.type = 'button';
    edit.setAttribute('aria-expanded', 'false');
    edit.addEventListener('click', () => toggleEditor(item, assignment, edit));
    actions.appendChild(edit);
    if (assignment.quiz) {
      const results = el('button', 'btn btn-ghost btn-small', 'See quiz results');
      results.type = 'button';
      results.setAttribute('aria-expanded', 'false');
      results.addEventListener('click', () => toggleQuizResults(item, assignment, results));
      actions.appendChild(results);
    }
    if (assignment.quiz) {
      // Said in words beside the button, so the state does not depend on
      // reading which label the button currently carries.
      if (assignment.closed === true) {
        item.appendChild(el('p', 'cr-assign__closed',
          'Closed: students cannot start or hand in this quiz.'));
      }
      const toggle = el('button', 'btn btn-ghost btn-small',
        assignment.closed === true ? 'Reopen quiz' : 'Close quiz');
      toggle.type = 'button';
      toggle.addEventListener('click', () => toggleQuiz(assignment));
      actions.appendChild(toggle);
    }
    const remove = el('button', 'btn btn-ghost btn-small', 'Remove');
    remove.type = 'button';
    remove.addEventListener('click', () => removeAssignment(assignment));
    actions.appendChild(remove);
    item.appendChild(actions);

    list.appendChild(item);
  }

  paintAssignmentPicker();
}

/* Rename an assignment or move its due date, in place. Deleting and
   re-setting work to fix a typo would lose nothing on the student side -- the
   record is derived from their events -- but it would make a teacher re-pick
   every unit and question, which is exactly the kind of chore that makes a tool
   feel unsafe to touch. */
function toggleEditor(item, assignment, button) {
  const existing = item.querySelector('.cr-assign__edit');
  if (existing) {
    existing.remove();
    button.setAttribute('aria-expanded', 'false');
    button.focus();
    return;
  }
  button.setAttribute('aria-expanded', 'true');
  const form = el('form', 'cr-assign__edit');
  const id = 'cr-edit-' + assignment.id;

  const titleRow = el('p', 'cr-field');
  const titleLabel = el('label', null, 'Name');
  titleLabel.htmlFor = id + '-title';
  const title = el('input');
  title.id = id + '-title';
  title.type = 'text';
  title.maxLength = 100;
  title.required = true;
  title.value = assignment.title || '';
  titleRow.append(titleLabel, title);

  const dueRow = el('p', 'cr-field');
  const dueLabel = el('label', null, 'Due');
  dueLabel.htmlFor = id + '-due';
  const due = el('input');
  due.id = id + '-due';
  due.type = 'date';
  due.required = true;
  due.value = CORE.dateInZone(CORE.toMillis(assignment.dueAt), classTimezone()) || '';
  dueRow.append(dueLabel, due);

  const note = el('p', 'cr-assign__note',
    'Changing the due date re-checks who is on time against the new date. '
    + 'Nothing a student has done is changed or lost.');
  const buttons = el('p', 'cr-assign__editbtns');
  const save = el('button', 'btn btn-primary btn-small', 'Save changes');
  save.type = 'submit';
  const cancel = el('button', 'btn btn-ghost btn-small', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', () => toggleEditor(item, assignment, button));
  buttons.append(save, cancel);
  const error = el('p', 'cr-error');
  error.setAttribute('role', 'alert');
  error.hidden = true;

  form.append(titleRow, dueRow, note, buttons, error);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    show(error, false);
    save.disabled = true;
    const classId = activeClassId;
    try {
      await updateAssignment(classId, assignment.id, {
        title: title.value,
        dueAt: due.value ? CORE.endOfDayIn(due.value, classTimezone()) : 0,
      });
      saved('Saved. "' + title.value.trim() + '" is due ' + due.value + '.');
      if (classId !== activeClassId) return;
      assignments = await readAssignments(classId);
      paintAssignments();
      paintGrid();
    } catch (err) {
      error.textContent = (err && err.message) || 'Could not save that. Check your connection and try again.';
      show(error, true);
      save.disabled = false;
    }
  });
  item.appendChild(form);
  title.focus();
}

/* How the class did on one quiz: each student's best and latest score, and
   which questions the class found hardest.

   Read on demand, not on page load: one small query per student (only their
   quiz.submitted events), which is cheap enough to offer behind a button and
   not worth paying on every dashboard open. The per-question numbers come from
   the marks each submission carries; submissions made before marks were
   recorded count towards the scores but not the breakdown. */
async function toggleQuizResults(item, assignment, button) {
  const existing = item.querySelector('.cr-quizres');
  if (existing) {
    existing.remove();
    button.setAttribute('aria-expanded', 'false');
    return;
  }
  button.setAttribute('aria-expanded', 'true');
  const box = el('div', 'cr-quizres');
  box.setAttribute('aria-busy', 'true');
  box.appendChild(el('p', 'cr-empty-note', 'Loading results...'));
  item.appendChild(box);

  const classId = activeClassId;
  const roster = students.filter((st) => !st.pending);
  let attempts;
  let questions = [];
  try {
    attempts = await Promise.all(roster.map((st) =>
      readQuizAttempts(classId, st.uid).catch(() => null)));
    const BANK = window.PyPathQuizBank;
    if (BANK) questions = BANK.pick(await BANK.load(assignment.quiz.unit), assignment.quiz.questionIds);
  } catch (err) {
    box.innerHTML = '';
    box.appendChild(el('p', 'cr-error', 'Could not load the results. Check your connection and try again.'));
    box.setAttribute('aria-busy', 'false');
    return;
  }
  if (classId !== activeClassId) return;
  box.innerHTML = '';
  box.setAttribute('aria-busy', 'false');

  const passMark = Number(assignment.quiz.passMark) || 0;
  const rows = roster.map((st, i) => {
    const mine = (attempts[i] || [])
      .filter((e) => e.payload && e.payload.assignmentId === assignment.id)
      .sort((a, b) => CORE.toMillis(a.at) - CORE.toMillis(b.at));
    return {
      student: st,
      failed: attempts[i] === null,
      tries: mine.length,
      best: mine.length ? Math.max(...mine.map((e) => Number(e.payload.score) || 0)) : null,
      latest: mine.length ? mine[mine.length - 1] : null,
    };
  }).sort((a, b) => String(a.student.displayName).localeCompare(String(b.student.displayName)));

  const done = rows.filter((r) => r.tries > 0);
  box.appendChild(el('p', 'cr-quizres__sum',
    done.length + ' of ' + rows.length + ' students have handed it in'
    + (done.length
      ? '. ' + done.filter((r) => r.best >= passMark).length + ' reached the mark of '
        + passMark + ', and the average best score is '
        + Math.round(done.reduce((n, r) => n + r.best, 0) / done.length) + '.'
      : '.')));

  const wrap = el('div', 'cr-tablewrap');
  const table = el('table', 'cr-table');
  const cap = el('caption', 'visually-hidden', 'Results for ' + assignment.title);
  table.appendChild(cap);
  const thead = el('thead');
  const hr = el('tr');
  for (const h of ['Student', 'Best score', 'Attempts', 'Last handed in']) {
    const th = el('th', null, h);
    th.scope = 'col';
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = el('tbody');
  for (const r of rows) {
    const tr = el('tr');
    const th = el('th');
    th.scope = 'row';
    const name = el('button', 'cr-roster__name', r.student.displayName);
    name.type = 'button';
    name.addEventListener('click', () => openStudentByUid(r.student.uid));
    th.appendChild(name);
    tr.appendChild(th);
    tr.appendChild(el('td', r.best == null ? null : (r.best >= passMark ? 'cr-quizres__ok' : 'cr-quizres__low'),
      r.failed ? 'Could not load' : r.best == null ? 'Not handed in'
        : r.best + ' / 100 ' + (r.best >= passMark ? '(reached the mark)' : '(below the mark)')));
    tr.appendChild(el('td', null, String(r.tries)));
    tr.appendChild(el('td', null, r.latest ? shortDate(CORE.toMillis(r.latest.at)) : '—'));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  box.appendChild(wrap);

  // Question by question, from each student's most recent submission.
  const Q = window.PyPathQuestions;
  const marked = done.filter((r) => Array.isArray(r.latest.payload.marks) && r.latest.payload.marks.length);
  if (questions.length && marked.length && Q) {
    box.appendChild(el('h4', 'cr-quizres__h', 'Question by question'));
    box.appendChild(el('p', 'cr-assign__note',
      'How many students got each question fully right on their latest attempt. '
      + 'The lowest are worth going over together.'));
    const stats = questions.map((q, i) => {
      const max = Q.score(q, null).total || 1;
      const right = marked.filter((r) => Number(r.latest.payload.marks[i]) >= max).length;
      return { q, i, right, pct: Math.round((right / marked.length) * 100) };
    });
    const lowest = Math.min(...stats.map((x) => x.pct));
    const list = el('ol', 'cr-quizres__qs');
    for (const x of stats) {
      const li = el('li', 'cr-quizres__q' + (x.pct === lowest && x.pct < 100 ? ' is-hardest' : ''));
      li.appendChild(el('span', 'cr-quizres__prompt', x.q.prompt || x.q.id));
      li.appendChild(el('span', 'cr-quizres__pct',
        x.right + ' of ' + marked.length + ' right (' + x.pct + '%)'
        + (x.pct === lowest && x.pct < 100 ? ' — most missed' : '')));
      list.appendChild(li);
    }
    box.appendChild(list);
  }
}

/* Close or reopen a quiz without removing it. Closing keeps every result
   already handed in and keeps the assignment on everyone's list; it only stops
   new attempts, and firestore.rules refuses a submission against a closed quiz,
   so a tab left open on the paper cannot hand one in afterwards either. */
async function toggleQuiz(assignment) {
  const error = $('[data-cr-assign-list-error]');
  show(error, false);
  const classId = activeClassId;
  const closing = assignment.closed !== true;
  try {
    await updateAssignment(classId, assignment.id, { closed: closing });
    saved(closing ? 'Quiz closed. Students cannot start it.' : 'Quiz reopened.');
    if (classId !== activeClassId) return;
    assignments = await readAssignments(classId);
    paintAssignments();
  } catch (err) {
    if (error && classId === activeClassId) {
      error.textContent = 'Could not ' + (closing ? 'close' : 'reopen')
        + ' that quiz. Check your connection and try again.';
      show(error, true);
    }
  }
}

async function removeAssignment(assignment) {
  // Deleting also re-locks whatever the assignment was holding open, which is
  // why this warns rather than just doing it.
  const ok = window.confirm('Remove "' + assignment.title + '"? Students lose the '
    + 'due date, and any unit it was keeping open goes back to the access setting.');
  if (!ok) return;
  const error = $('[data-cr-assign-list-error]');
  show(error, false);
  const classId = activeClassId;
  try {
    await deleteAssignment(classId, assignment.id);
    if (classId !== activeClassId) return;
    assignments = await readAssignments(classId);
    paintAssignments();
    paintGrid();
  } catch (err) {
    if (error && classId === activeClassId) {
      error.textContent = 'Could not remove that assignment. Check your connection and try again.';
      show(error, true);
    }
  }
}

function paintAssignmentPicker() {
  const pick = $('[data-cr-assign-pick]');
  if (!pick) return;
  const previous = pick.value;
  pick.innerHTML = '';
  for (const assignment of assignments) {
    const option = el('option', null, assignment.title);
    option.value = assignment.id;
    pick.appendChild(option);
  }
  if (assignments.some((a) => a.id === previous)) pick.value = previous;
  else scopeAssignment = assignments.length ? assignments[0].id : null;
  if (scopeAssignment) pick.value = scopeAssignment;

  const radio = $('input[name="cr-scope"][value="assignment"]');
  // An empty lens is not a lens. Offering it would give a teacher a blank grid
  // and no way to tell whether that meant "nothing assigned" or "nobody did it".
  if (radio) radio.disabled = assignments.length === 0;
}

/* The builder's target lists, filled from the generated manifest so a teacher
   picks a lesson by its title rather than by a URL. */
function paintAssignBuilder() {
  const units = $('[data-cr-assign-units]');
  const unitPick = $('[data-cr-assign-lesson-unit]');
  const total = (CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10;

  if (units && !units.children.length) {
    for (let u = 1; u <= total; u += 1) {
      const label = el('label', 'cr-check ak-frame ak-frame-field/2');
      const box = el('input');
      box.type = 'checkbox';
      box.value = String(u);
      box.setAttribute('data-cr-assign-unit', '');
      label.appendChild(box);
      label.appendChild(el('span', null, 'Unit ' + u));
      units.appendChild(label);
    }
  }

  if (unitPick && !unitPick.options.length) {
    for (let u = 1; u <= total; u += 1) {
      const option = el('option', null, 'Unit ' + u);
      option.value = String(u);
      unitPick.appendChild(option);
    }
    paintAssignLessons(1);
  }
}

function paintAssignLessons(unit) {
  const host = $('[data-cr-assign-lessons]');
  if (!host) return;
  host.innerHTML = '';
  const lessons = ((manifest && manifest.lessons) || []).filter((l) => l.unit === Number(unit));
  for (const lesson of lessons) {
    const label = el('label', 'cr-check ak-frame ak-frame-field/2');
    const box = el('input');
    box.type = 'checkbox';
    box.value = lesson.path;
    box.setAttribute('data-cr-assign-lesson', '');
    label.appendChild(box);
    label.appendChild(el('span', null, lesson.title));
    host.appendChild(label);
  }
}

/* ------------------------------------------------------------ unit access */

function paintSolutions() {
  const box = $('[data-cr-show-solutions]');
  const klass = classes.filter((c) => c.id === activeClassId)[0];
  if (!box || !klass) return;
  // Absent means allowed, the same reading class-policy.js uses, so a class
  // created before this setting existed shows the box ticked rather than
  // silently reporting that its students have lost something.
  box.checked = klass.showSolutions !== false;
}

function paintRetakes() {
  const box = $('[data-cr-max-attempts]');
  const klass = classes.filter((c) => c.id === activeClassId)[0];
  if (!box || !klass) return;
  const POLICY = window.PyPathPolicy;
  const cap = POLICY ? POLICY.normalizeAttemptCap(klass.maxTestAttempts) : null;
  // The empty option is "unlimited", which is what an absent field means. A
  // stored value the list does not offer falls back to it too, because a
  // select assigned a value with no matching option lands on none -- better
  // than quietly showing the nearest number as though it were the setting.
  box.value = cap === null ? '' : String(cap);
}

/* "Saved", said once and then cleared. No animation, so nothing moves for a
   teacher who has asked for reduced motion; the live region does the work. */
let toastTimer = null;
function saved(message) {
  const toast = $('[data-cr-toast]');
  if (!toast) return;
  toast.textContent = message || 'Saved';
  show(toast, true);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => show(toast, false), 3500);
}

/* When this class's tests open: with their unit, or when the teacher ticks
   them. Unlike unit access, Unit 1 is a real tick here -- holding the Unit 1
   test shut is the case that asked for this. */
function paintTestGate() {
  const klass = classes.filter((c) => c.id === activeClassId)[0];
  if (!klass) return;
  const POLICY = window.PyPathPolicy;
  const gate = POLICY ? POLICY.normalizeTestGate(klass.testGate) : 'unit';
  const open = (klass.openTests || []).map(Number);

  const radio = $('input[name="cr-test-gate"][value="' + gate + '"]');
  if (radio) radio.checked = true;

  const host = $('[data-cr-test-units]');
  if (!host) return;
  show($('[data-cr-test-pick]'), gate === 'manual');
  if (!host.children.length) {
    const total = (CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10;
    for (let u = 1; u <= total; u += 1) {
      const label = el('label', 'cr-check ak-frame ak-frame-field/2');
      const box = el('input');
      box.type = 'checkbox';
      box.value = String(u);
      box.setAttribute('data-cr-test-unit', '');
      label.appendChild(box);
      label.appendChild(el('span', null, 'Unit ' + u));
      host.appendChild(label);
    }
  }
  $$('[data-cr-test-unit]', host).forEach((box) => {
    box.checked = open.indexOf(Number(box.value)) !== -1;
  });
}

async function saveTestGate() {
  const error = $('[data-cr-tests-error]');
  show(error, false);
  const picked = $('input[name="cr-test-gate"]:checked');
  const gate = picked ? picked.value : 'unit';
  const units = $$('[data-cr-test-unit]:checked').map((b) => Number(b.value));
  const classId = activeClassId;
  try {
    const result = await setTestGate(classId, gate, units);
    const klass = classes.filter((c) => c.id === classId)[0];
    if (klass) {
      klass.testGate = result.testGate;
      klass.openTests = result.openTests;
    }
    saved(result.testGate === 'manual'
      ? (result.openTests.length
        ? 'Saved. Open tests: Unit ' + result.openTests.join(', ') + '.'
        : 'Saved. Every unit test is shut until you open it.')
      : 'Saved. Each test opens with its unit.');
  } catch (err) {
    if (error) {
      error.textContent = 'Could not save that. Check your connection and try again.';
      show(error, true);
    }
  }
  // Repaint either way: after a failure this puts the controls back to what
  // is actually stored, which is what students are actually getting.
  if (classId === activeClassId) {
    paintTestGate();
    paintTestResults();
  }
}

/* Every question a unit's test can draw, with the answers. */
async function paintPool() {
  const pick = $('[data-cr-pool-unit]');
  const host = $('[data-cr-pool]');
  const error = $('[data-cr-pool-error]');
  if (!pick || !host) return;
  show(error, false);
  host.innerHTML = '';
  const unit = Number(pick.value);
  if (!unit) return;
  host.setAttribute('aria-busy', 'true');
  try {
    // Loaded on first use, like the student record: most visits never open it.
    const { loadPools, poolNode } = await import('/assets/js/test-paper-view.js');
    const pools = await loadPools(unit, 'units');
    if (Number(pick.value) !== unit) return;
    host.appendChild(poolNode(pools));
  } catch (err) {
    if (error) {
      error.textContent = 'Could not load the Unit ' + unit + ' questions. Check your connection and try again.';
      show(error, true);
    }
  } finally {
    host.setAttribute('aria-busy', 'false');
  }
}

function fillPoolPicker() {
  const pick = $('[data-cr-pool-unit]');
  if (!pick || pick.options.length > 1) return;
  const total = (CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10;
  for (let u = 1; u <= total; u += 1) {
    const option = el('option', null, 'Unit ' + u + ' test');
    option.value = String(u);
    pick.appendChild(option);
  }
}

function paintAccess() {
  const klass = classes.filter((c) => c.id === activeClassId)[0];
  if (!klass) return;
  const POLICY = window.PyPathPolicy;
  const mode = POLICY ? POLICY.normalizeMode(klass.lockMode) : 'sequential';
  const open = klass.manualUnlocks || [];

  const radio = $('input[name="cr-lock-mode"][value="' + mode + '"]');
  if (radio) radio.checked = true;

  const host = $('[data-cr-access-units]');
  if (!host) return;
  // The unit list is only meaningful when the teacher's list is the rule.
  show($('[data-cr-access-pick]'), mode === 'manual');
  if (host.children.length) {
    $$('[data-cr-access-unit]', host).forEach((box) => {
      box.checked = Number(box.value) === 1 || open.map(Number).indexOf(Number(box.value)) !== -1;
    });
    return;
  }

  const total = (CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10;
  for (let u = 1; u <= total; u += 1) {
    const label = el('label', 'cr-check ak-frame ak-frame-field/2');
    const box = el('input');
    box.type = 'checkbox';
    box.value = String(u);
    box.setAttribute('data-cr-access-unit', '');
    box.checked = open.map(Number).indexOf(u) !== -1;
    // Unit 1 is always open, in every mode, so the control does not pretend
    // otherwise by offering a tick that would change nothing.
    if (u === 1) {
      box.checked = true;
      box.disabled = true;
    }
    label.appendChild(box);
    label.appendChild(el('span', null, 'Unit ' + u));
    host.appendChild(label);
  }
}

/* --------------------------------------------------------------- painting */

function paintAttention() {
  const table = $('[data-cr-attention-table]');
  const body = $('[data-cr-attention-body]');
  const empty = $('[data-cr-attention-empty]');
  if (!body) return;

  const rows = CORE.needsAttention(students, {
    now: Date.now(),
    lessonTitles: lessonTitles(),
  });

  body.innerHTML = '';
  show(table, rows.length > 0);
  show(empty, rows.length === 0);

  for (const row of rows) {
    const tr = el('tr', 'cr-row cr-row--' + row.kind);
    // The student's name is the row header, so a screen reader reading a cell
    // out of context still says who it is about.
    const th = el('th', 'cr-row__who', row.displayName);
    th.scope = 'row';
    tr.appendChild(th);
    tr.appendChild(el('td', 'cr-row__why', row.reason));
    tr.appendChild(el('td', 'cr-row__do', row.nextStep));

    const go = el('td', 'cr-row__go');
    // A waiting certificate is not a lesson, and a link that says "open
    // lesson" and goes to the certificate page is a small lie in the one
    // column whose whole job is telling you where to go next.
    const isCert = row.kind === 'certificate';
    const link = el('a', 'cr-link', isCert ? 'See certificates' : 'Open lesson');
    link.href = isCert ? '#cr-certs-h' : row.lessonPath;
    link.setAttribute('aria-label', isCert
      ? 'Go to the certificate decision for ' + row.displayName
      : 'Open ' + (lessonTitles()[row.lessonPath] || row.lessonPath)
        + ' for ' + row.displayName);
    if (isCert) {
      // The section it points at is folded shut by default, so open it rather
      // than scrolling someone to a closed heading.
      link.addEventListener('click', () => {
        const fold = $('[data-cr-fold="certs"]');
        if (fold) fold.open = true;
      });
    }
    go.appendChild(link);
    tr.appendChild(go);
    body.appendChild(tr);
  }
  paintSkillGaps();
}

/* "Where the class is stuck": per-skill counts from the same summary-backed
   events the attention table uses, so it costs no reads beyond the model
   artifact (one static file, fetched once). class-skill-gaps.js explains why
   this counts attempts rather than running the practice model. */
let skillArtifact;
function paintSkillGaps() {
  const section = $('[data-cr-gaps]');
  const body = $('[data-cr-gaps-body]');
  const G = window.PyPathSkillGaps;
  if (!section || !body || !G) return;
  if (skillArtifact === undefined) {
    skillArtifact = null;
    fetch('/assets/data/model/mastery-v1.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((art) => { skillArtifact = art || false; paintSkillGaps(); })
      .catch(() => { skillArtifact = false; });
    return;
  }
  if (!skillArtifact) return;
  const rows = G.classSkillGaps(students, skillArtifact, CORE.attemptsByExercise);
  body.innerHTML = '';
  show($('[data-cr-gaps-table]'), rows.length > 0);
  show($('[data-cr-gaps-empty]'), rows.length === 0);
  for (const row of rows) {
    const tr = el('tr', 'cr-gap');
    const th = el('th', 'cr-gap__skill', row.name);
    th.scope = 'row';
    tr.appendChild(th);
    tr.appendChild(el('td', 'cr-gap__evidence', row.evidence));
    const go = el('td', 'cr-gap__go');
    if (row.lessonPath) {
      const link = el('a', 'cr-link', row.lessonTitle);
      link.href = row.lessonPath;
      go.appendChild(link);
    }
    tr.appendChild(go);
    body.appendChild(tr);
  }
  show(section, true);
}

function sortedStudents() {
  const byUnit = lessonsByUnit();
  const copy = students.slice();
  copy.sort((a, b) => {
    if (sortBy === 'percent') {
      return CORE.percentComplete(b.events, byUnit) - CORE.percentComplete(a.events, byUnit);
    }
    if (sortBy === 'active') {
      return CORE.lastEventAt(b.events) - CORE.lastEventAt(a.events);
    }
    return String(a.displayName).localeCompare(String(b.displayName));
  });
  return copy;
}

/* ---------------------------------------------------------------- roster */

/* The roster view: one row per student, a handful of high-signal columns.
 *
 * Why this exists, and why it leads. The unit grid is one cell per student per
 * unit. At one student that is 10 cells and reads beautifully; at forty it is
 * 400, and a teacher scanning it top to bottom is doing the summarising the
 * page should have done for them. This is the same data asked a different
 * question -- "who is behind" rather than "how did the class find Unit 4" --
 * and it answers it in one row each.
 *
 * Nothing is removed to make room for it. The grid is a click away and keeps
 * its scope, its unit picker, its assignment lens and its sort.
 *
 * Every column is a number or a date a teacher can act on, and every one of
 * them is computed by classroom-core.js rather than here, so this view and the
 * grid and the CSV export cannot disagree about what any of it means.
 */
const ROSTER_COLUMNS = [
  { key: 'name', label: 'Student', align: 'left' },
  { key: 'percent', label: 'Progress', align: 'right' },
  { key: 'units', label: 'Units done', align: 'right' },
  { key: 'test', label: 'Latest test', align: 'right' },
  { key: 'work', label: 'Work done', align: 'right' },
  { key: 'active', label: 'Last active', align: 'right' },
  { key: 'flag', label: 'Flagged', align: 'left' },
];

function daysSince(millis, now) {
  if (!millis) return null;
  return Math.floor((now - millis) / DAY_MS);
}

/* "3 days ago" beats a date here: a teacher is deciding whether to walk over,
   and the arithmetic between today's date and the 24th is work they should not
   have to do standing up. */
function agoLabel(millis, now) {
  const days = daysSince(millis, now);
  if (days === null) return { text: 'never', stale: true };
  if (days <= 0) return { text: 'today', stale: false };
  if (days === 1) return { text: 'yesterday', stale: false };
  return { text: days + ' days ago', stale: days >= (CORE.IDLE_DAYS || 7) };
}

/* The most recent sitting of any end-of-unit test, with its mark.
 *
 * The most recent rather than the best: this column is "how did that go", and a
 * teacher who wants the best score has the student's own detail panel a click
 * away. The mark is out of 100 the same way the test page reports it. */
function latestTest(events, overrides) {
  let best = null;
  for (const event of events || []) {
    if (event.type !== 'test.submitted') continue;
    const at = CORE.toMillis(event.at);
    if (best && at <= best.at) continue;
    const p = (event.payload || {});
    best = { at, unit: Number(p.unit) || 0, score: Number(p.score) || 0 };
  }

  /* A teacher's correction, applied on top and SAID SO.
   *
   * The original is kept on the row rather than replaced, because a corrected
   * score that hid what the student actually scored would destroy the evidence
   * this page exists to provide -- and one that hid who corrected it would be
   * worse. The cell shows the adjusted mark, marks it as adjusted, and names
   * the person and the reason in its title. */
  return best ? withGradeOverride(best, overrides) : best;
}

/* Applies a teacher's grade correction for result.unit to a { unit, score }
   result, keeping the original beside it. The one place a correction is
   applied, so the roster column and the test results table cannot disagree. */
function withGradeOverride(best, overrides) {
  let out = best;
  for (const o of overrides || []) {
    if (!o || o.kind !== 'grade' || Number(o.unit) !== best.unit) continue;
    const outOf = Number(o.outOf) || 100;
    out = {
      ...out,
      score: Math.round((Number(o.score) / outOf) * 100),
      original: best.score,
      adjustedBy: o.byName || 'a teacher',
      reason: o.reason || '',
    };
  }
  return out;
}

/* ------------------------------------------------------- test results */

/* Every student's best mark on every unit test. Columns are the units anybody
   has sat, plus any test the teacher has opened by hand, so a class early in
   the course sees two columns rather than ten mostly empty ones. */
function paintTestResults() {
  const head = $('[data-cr-results-head]');
  const body = $('[data-cr-results-body]');
  const foot = $('[data-cr-results-foot]');
  if (!head || !body || !foot) return;
  const klass = classes.filter((c) => c.id === activeClassId)[0] || {};
  const POLICY = window.PyPathPolicy;
  const manual = POLICY && POLICY.normalizeTestGate(klass.testGate) === 'manual';
  const open = (klass.openTests || []).map(Number);
  const total = (CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10;
  const pass = CORE.UNIT_TEST_PASS_MARK || 70;

  const rows = students
    .filter((st) => !st.pending)
    .map((st) => {
      const marks = {};
      for (let u = 1; u <= total; u += 1) {
        const best = CORE.bestTestScore(st.events, u);
        if (best) marks[u] = withGradeOverride({ unit: u, score: best.percent }, st.overrides);
      }
      return { student: st, marks };
    })
    .sort((a, b) => String(a.student.displayName).localeCompare(String(b.student.displayName)));

  const units = [];
  for (let u = 1; u <= total; u += 1) {
    if (rows.some((r) => r.marks[u]) || (manual && open.indexOf(u) !== -1)) units.push(u);
  }

  head.innerHTML = '';
  body.innerHTML = '';
  foot.innerHTML = '';
  show($('[data-cr-results-empty]'), units.length === 0);
  show($('[data-cr-results-wrap]'), units.length > 0);
  if (!units.length) return;

  const hr = el('tr');
  const corner = el('th', null, 'Student');
  corner.scope = 'col';
  hr.appendChild(corner);
  for (const u of units) {
    const th = el('th', 'cr-results__unit');
    th.scope = 'col';
    th.appendChild(document.createTextNode('Unit ' + u));
    if (manual) {
      th.appendChild(el('span', 'cr-results__gate ' + (open.indexOf(u) !== -1 ? 'is-open' : 'is-shut'),
        open.indexOf(u) !== -1 ? 'open' : 'shut'));
    }
    hr.appendChild(th);
  }
  head.appendChild(hr);

  for (const row of rows) {
    const tr = el('tr');
    const th = el('th', 'cr-results__who');
    th.scope = 'row';
    const link = el('button', 'cr-roster__name', row.student.displayName);
    link.type = 'button';
    link.addEventListener('click', () => openStudentByUid(row.student.uid));
    th.appendChild(link);
    tr.appendChild(th);
    for (const u of units) {
      const mark = row.marks[u];
      const td = el('td', 'cr-results__cell');
      if (!mark) {
        td.appendChild(el('span', 'cr-results__none', '—'));
        td.appendChild(el('span', 'visually-hidden', 'not taken'));
      } else {
        const passed = mark.score >= pass;
        td.classList.add(passed ? 'is-pass' : 'is-below');
        td.appendChild(el('span', 'cr-results__score', String(mark.score)));
        td.appendChild(el('span', 'cr-results__word', passed ? 'passed' : 'not yet'));
        if (mark.original != null) {
          td.appendChild(el('span', 'cr-results__adj', 'adjusted'));
          td.title = 'Adjusted by ' + mark.adjustedBy + ' from ' + mark.original
            + (mark.reason ? ': ' + mark.reason : '');
        }
      }
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }

  // The class, per test: how many passed and the average of those who sat it.
  const fr = el('tr', 'cr-results__total');
  const fth = el('th', null, 'Class');
  fth.scope = 'row';
  fr.appendChild(fth);
  for (const u of units) {
    const sat = rows.map((r) => r.marks[u]).filter(Boolean);
    const passed = sat.filter((m) => m.score >= pass).length;
    const avg = sat.length ? Math.round(sat.reduce((n, m) => n + m.score, 0) / sat.length) : null;
    fr.appendChild(el('td', 'cr-results__sum', sat.length
      ? passed + ' of ' + sat.length + ' passed, average ' + avg
      : 'Nobody yet'));
  }
  foot.appendChild(fr);
}

function rosterRows() {
  const now = Date.now();
  const byUnit = lessonsByUnit();
  const total = (CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10;

  /* The same rows the "Needs attention" table at the top of the page is built
     from, reused rather than recomputed, so a student flagged there is flagged
     here and the two can never disagree. Highest priority wins the cell. */
  const flags = new Map();
  CORE.needsAttention(students, { now, lessonTitles: lessonTitles() })
    .forEach((row) => {
      const held = flags.get(row.uid);
      if (!held || row.priority < held.priority) flags.set(row.uid, row);
    });

  return students.map((student) => {
    const events = student.events || [];

    let unitsDone = 0;
    for (let u = 1; u <= total; u += 1) {
      const state = CORE.unitState(events, byUnit[u] || [], u);
      if (state === 'passed' || state === 'verified') unitsDone += 1;
    }

    let workDone = 0;
    let overdue = 0;
    for (const assignment of assignments) {
      const state = statusFor(assignment, student).state;
      if (state === 'done-on-time' || state === 'done-late') workDone += 1;
      // Late and still not done. Deliberately not counting 'done-late': that
      // student handed it in, and a segment called Overdue that keeps showing
      // them after they have finished is a segment a teacher stops trusting.
      if (state === 'overdue') overdue += 1;
    }

    return {
      student,
      uid: student.uid,
      name: student.displayName,
      pending: !!student.pending,
      percent: student.pending ? null : CORE.percentComplete(events, byUnit),
      units: student.pending ? null : unitsDone,
      unitsTotal: total,
      test: student.pending ? null : latestTest(events, student.overrides),
      work: workDone,
      workTotal: assignments.length,
      overdue,
      active: CORE.lastEventAt(events) || student.lastActiveAt || 0,
      flag: flags.get(student.uid) || null,
    };
  });
}

function sortRoster(rows) {
  const dir = rosterSort.dir;
  const key = rosterSort.key;
  const num = (v) => (v === null || v === undefined ? -1 : v);
  return rows.slice().sort((a, b) => {
    if (key === 'name') return dir * String(a.name).localeCompare(String(b.name));
    if (key === 'flag') {
      // Flagged first when descending, and by urgency within that, because
      // "show me who needs me" is the only reason to sort on this column.
      const av = a.flag ? 10 - a.flag.priority : -1;
      const bv = b.flag ? 10 - b.flag.priority : -1;
      return dir * (bv - av);
    }
    if (key === 'test') {
      return dir * (num(b.test && b.test.score) - num(a.test && a.test.score));
    }
    return dir * (num(b[key]) - num(a[key]));
  });
}

function rosterHeadCell(col) {
  const th = el('th', 'cr-roster__h cr-roster__h--' + col.align);
  th.scope = 'col';
  const button = el('button', 'cr-roster__sort', col.label);
  button.type = 'button';
  button.setAttribute('data-cr-roster-sort', col.key);
  const active = rosterSort.key === col.key;
  th.setAttribute('aria-sort', active ? (rosterSort.dir === 1 ? 'ascending' : 'descending') : 'none');
  if (active) {
    button.classList.add('is-sorted');
    // A character, not only a colour or a rotation: this table gets printed.
    button.appendChild(el('span', 'cr-roster__arrow', rosterSort.dir === 1 ? '\u2191' : '\u2193'));
  }
  th.appendChild(button);
  return th;
}

/* A proportion drawn as well as written. The number is the fact and the bar is
   the shape of the column -- forty of these read as a distribution at a glance,
   which forty bare percentages do not. */
function percentCell(row) {
  const td = el('td', 'cr-roster__c cr-roster__c--right');
  if (row.percent === null) {
    td.appendChild(el('span', 'cr-roster__pending', 'loading'));
    return td;
  }
  const wrap = el('div', 'cr-meter');
  const fill = el('span', 'cr-meter__fill');
  fill.style.width = Math.max(0, Math.min(100, row.percent)) + '%';
  wrap.appendChild(fill);
  td.appendChild(el('span', 'cr-roster__num', row.percent + '%'));
  td.appendChild(wrap);
  return td;
}

/* Which segment the roster is showing. Not persisted: a segment is a question
   a teacher is asking right now, and coming back tomorrow to a roster still
   hiding two thirds of the class -- with the reason three scrolls up -- is a
   worse failure than re-clicking a button. */
let rosterSegment = 'all';

/* THE SEGMENTS, each one a question rather than a property.
 *
 * A teacher's real question is almost never "show me everything"; it is "who is
 * stuck", "who is behind on what I set", "who never started", "who has gone
 * quiet". The full grid answers all four badly at once, which is what makes 50
 * students x 10 units unreadable -- everything shown, nothing prioritised.
 *
 * Each predicate reads the row the roster already computed, so a segment can
 * never disagree with the column next to it. `attention` in particular reuses
 * the very same flag the "Needs attention" table at the top of the page is
 * built from, rather than recomputing something similar. */
const SEGMENTS = {
  all: {
    label: 'Everyone',
    test: () => true,
    empty: '',
  },
  attention: {
    label: 'Needs attention',
    test: (row) => !!row.flag,
    empty: 'Nobody is flagged. Nothing here needs you right now.',
  },
  overdue: {
    label: 'Overdue',
    test: (row) => row.overdue > 0,
    empty: 'Nobody is overdue on the work that has been set.',
  },
  notstarted: {
    label: 'Not started',
    // Joined and has done nothing at all -- distinct from "behind", which is
    // someone who is working and slowly.
    test: (row) => !row.active || row.percent === 0,
    empty: 'Everyone in this class has started.',
  },
  idle: {
    label: 'Inactive 7+ days',
    test: (row, now) => {
      const days = daysSince(row.active, now);
      return days === null || days >= (CORE.IDLE_DAYS || 7);
    },
    empty: 'Everyone has been active in the last week.',
  },
};

function paintSegments(rows, now) {
  const wrap = $('[data-cr-segments]');
  if (!wrap) return;
  for (const btn of wrap.querySelectorAll('[data-cr-seg]')) {
    const key = btn.getAttribute('data-cr-seg');
    const seg = SEGMENTS[key];
    if (!seg) continue;
    const n = rows.filter((r) => seg.test(r, now)).length;
    const slot = btn.querySelector('[data-cr-seg-n]');
    // The count lives ON the control so "is anyone overdue" is answered
    // without clicking it. A segment that reads zero is the answer.
    if (slot) slot.textContent = String(n);
    btn.classList.toggle('is-on', key === rosterSegment);
    btn.classList.toggle('is-zero', n === 0 && key !== 'all');
    btn.setAttribute('aria-pressed', key === rosterSegment ? 'true' : 'false');
  }
}

/* Segment buttons. Delegated from the document like every other control on
   this page, so a repaint cannot leave a dead button behind. */
document.addEventListener('click', (e) => {
  const btn = e.target.closest && e.target.closest('[data-cr-seg]');
  if (!btn) return;
  const key = btn.getAttribute('data-cr-seg');
  if (!SEGMENTS[key]) return;
  // Clicking the segment you are already in returns you to everyone, so the
  // control is its own undo and there is no separate "clear" to hunt for.
  rosterSegment = rosterSegment === key ? 'all' : key;
  paintRoster();
});

function paintRoster() {
  const head = $('[data-cr-roster-head]');
  const body = $('[data-cr-roster-body]');
  const table = $('[data-cr-roster]');
  const empty = $('[data-cr-roster-empty]');
  if (!head || !body) return;

  const now = Date.now();
  const all = sortRoster(rosterRows());
  paintSegments(all, now);

  const seg = SEGMENTS[rosterSegment] || SEGMENTS.all;
  const rows = all.filter((r) => seg.test(r, now));

  /* Says what is being hidden, and does so in the live region rather than only
     by the pressed button. A roster showing four of thirty students with no
     explanation is the single most confusing state this page can be in, and it
     is exactly the state someone lands in after switching tabs and coming
     back. */
  const note = $('[data-cr-segnote]');
  if (note) {
    const hidden = all.length - rows.length;
    show(note, rosterSegment !== 'all');
    note.textContent = rosterSegment === 'all' ? ''
      : `${seg.label}: ${rows.length} of ${all.length} students`
        + (hidden ? ` (${hidden} hidden)` : '');
  }

  show(table, rows.length > 0);
  show(empty, all.length === 0);

  // A segment that matches nobody is good news, not an error, and says so in
  // its own words rather than reusing "no students have joined yet".
  const none = $('[data-cr-roster-none]');
  if (none) {
    show(none, all.length > 0 && rows.length === 0);
    none.textContent = seg.empty;
  }

  head.innerHTML = '';
  ROSTER_COLUMNS.forEach((col) => head.appendChild(rosterHeadCell(col)));

  body.innerHTML = '';

  for (const row of rows) {
    const tr = el('tr', 'cr-roster__row');

    const name = el('th', 'cr-roster__who');
    name.scope = 'row';
    const open = el('button', 'cr-roster__name', row.name);
    open.type = 'button';
    open.setAttribute('data-cr-open-student', row.uid);
    name.appendChild(open);
    if (row.pending) name.appendChild(el('span', 'cr-grid__pending', 'just joined'));
    tr.appendChild(name);

    tr.appendChild(percentCell(row));

    const units = el('td', 'cr-roster__c cr-roster__c--right');
    units.textContent = row.units === null ? '—' : row.units + ' / ' + row.unitsTotal;
    tr.appendChild(units);

    const test = el('td', 'cr-roster__c cr-roster__c--right');
    if (!row.test) {
      test.textContent = '—';
      test.title = 'No end-of-unit test sat yet';
    } else {
      const passed = row.test.score >= 70;
      test.appendChild(el('span', 'cr-roster__score is-' + (passed ? 'pass' : 'below'),
        row.test.score + (passed ? '' : ' \u2022')));
      test.appendChild(el('span', 'cr-roster__unit', ' U' + row.test.unit));
      test.title = 'Unit ' + row.test.unit + ' test, most recent sitting: '
        + row.test.score + ' out of 100'
        + (passed ? '' : ' (below the 70 needed to pass)');
      /* An adjusted score says so on the cell, not only in a tooltip. A mark
         a teacher changed and a mark a student earned are different facts and
         must not look identical. */
      if (row.test.original != null) {
        const mark = el('abbr', 'cr-roster__adj', '\u2020');
        mark.title = 'Adjusted from ' + row.test.original + ' by '
          + row.test.adjustedBy
          + (row.test.reason ? ' \u2014 ' + row.test.reason : '');
        test.appendChild(mark);
        test.title += '. Adjusted from ' + row.test.original + ' by '
          + row.test.adjustedBy
          + (row.test.reason ? ': ' + row.test.reason : '');
      }
    }
    tr.appendChild(test);

    const work = el('td', 'cr-roster__c cr-roster__c--right');
    work.textContent = row.workTotal ? row.work + ' / ' + row.workTotal : '—';
    if (row.workTotal) {
      work.title = row.work + ' of ' + row.workTotal + ' assignments finished';
      if (row.work < row.workTotal) work.classList.add('is-behind');
    }
    tr.appendChild(work);

    const active = el('td', 'cr-roster__c cr-roster__c--right');
    const ago = agoLabel(row.active, now);
    active.textContent = ago.text;
    if (ago.stale) active.classList.add('is-stale');
    tr.appendChild(active);

    const flag = el('td', 'cr-roster__c');
    if (row.flag) {
      // The mark carries a character as well as a colour, like every other
      // mark on this page, because the printout is greyscale.
      flag.appendChild(el('span', 'cr-roster__flag', '!'));
      flag.appendChild(el('span', 'cr-roster__reason', row.flag.reason));
      flag.title = row.flag.reason + '. ' + row.flag.nextStep;
    } else {
      flag.textContent = '';
    }
    tr.appendChild(flag);

    body.appendChild(tr);
  }
}

/* The picker. Same list, same order as the roster, so the name a teacher just
   read in a row is where they expect it in the menu. */
function paintStudentPicker() {
  const pick = $('[data-cr-student-pick]');
  if (!pick) return;
  const chosen = pick.value;
  pick.innerHTML = '';
  const first = el('option', null, students.length
    ? 'Choose a student\u2026' : 'No students yet');
  first.value = '';
  pick.appendChild(first);
  sortRoster(rosterRows()).forEach((row) => {
    const option = el('option', null, row.name);
    option.value = row.uid;
    pick.appendChild(option);
  });
  pick.value = chosen;
  pick.disabled = students.length === 0;
}

function paintView() {
  $$('[data-cr-pane]').forEach((pane) => {
    pane.hidden = pane.getAttribute('data-cr-pane') !== view;
  });
  const radio = $('input[name="cr-view"][value="' + view + '"]');
  if (radio) radio.checked = true;
}

function paintKey() {
  const list = $('[data-cr-key]');
  if (!list) return;
  list.innerHTML = '';
  for (const state of CORE.MASTERY) {
    const item = el('li', 'cr-key__item');
    item.appendChild(el('span', 'cr-cell__mark cr-state--' + state, CORE.MASTERY_MARK[state]));
    item.appendChild(el('span', 'cr-key__label', CORE.MASTERY_LABEL[state]));
    list.appendChild(item);
  }
}

function activeAssignment() {
  return assignments.filter((a) => a.id === scopeAssignment)[0] || null;
}

function columns() {
  if (scope === 'assignment') {
    const assignment = activeAssignment();
    if (!assignment) return [];
    const titles = lessonTitles();
    return (assignment.units || []).map((u) => ({
      key: u, label: 'U' + u, full: 'Unit ' + u, part: 'unit',
    })).concat((assignment.lessonPaths || []).map((path) => ({
      key: path, label: 'L', full: titles[path] || path, part: 'lesson',
    })));
  }
  if (scope === 'lessons') {
    const lessons = ((manifest && manifest.lessons) || []).filter((l) => l.unit === scopeUnit);
    return lessons.map((l) => ({ key: l.path, label: String(l.order), full: l.title }));
  }
  return Array.from({ length: (CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10 }, (_, i) => ({
    key: i + 1,
    label: 'U' + (i + 1),
    full: 'Unit ' + (i + 1),
  }));
}

function stateFor(student, column) {
  if (scope === 'assignment') {
    if (column.part === 'unit') {
      return CORE.unitState(student.events, lessonsByUnit()[column.key] || [], column.key);
    }
    const verified = CORE.verifiedUnits(student.events);
    const unit = CURRICULUM ? CURRICULUM.unitOf(column.key) : null;
    return CORE.lessonState(student.events, column.key, !!verified[unit]);
  }
  if (scope === 'lessons') {
    const verified = CORE.verifiedUnits(student.events)[scopeUnit];
    return CORE.lessonState(student.events, column.key, !!verified);
  }
  return CORE.unitState(student.events, lessonsByUnit()[column.key] || [], column.key);
}

/* Whether this cell's target is assigned, and how it stands.
 *
 * Only the two states worth interrupting a grid for are drawn: done late, and
 * past due with nothing done. On time and not-yet-due are the ordinary case and
 * would be noise on every cell of an assigned unit.
 *
 * Null when nothing is assigned here, or in the assignment lens, where every
 * column is assigned by definition and marking them all would say nothing.
 */
function overlayFor(student, col) {
  if (scope === 'assignment' || !assignments.length) return null;
  const key = scope === 'lessons' ? 'lessonPaths' : 'units';
  const value = scope === 'lessons' ? col.key : Number(col.key);

  let worst = null;
  for (const assignment of assignments) {
    const targets = (assignment[key] || []).map((t) => (key === 'units' ? Number(t) : t));
    if (targets.indexOf(value) === -1) continue;
    const state = statusFor(assignment, student).state;
    // Overdue outranks late: one is still outstanding, the other is finished.
    if (state === 'overdue') return 'overdue';
    if (state === 'done-late') worst = 'done-late';
  }
  return worst;
}

function paintGrid() {
  const head = $('[data-cr-grid-head]');
  const body = $('[data-cr-grid-body]');
  const table = $('[data-cr-grid]');
  const empty = $('[data-cr-grid-empty]');
  if (!head || !body) return;

  const list = sortedStudents();
  show(table, list.length > 0);
  show(empty, list.length === 0);

  head.innerHTML = '';
  const corner = el('th', 'cr-grid__corner', 'Student');
  corner.scope = 'col';
  head.appendChild(corner);
  const cols = columns();
  for (const col of cols) {
    const th = el('th', 'cr-grid__col');
    th.scope = 'col';
    th.title = col.full;
    th.appendChild(el('span', null, col.label));
    th.appendChild(el('span', 'visually-hidden', ' ' + col.full));
    head.appendChild(th);
  }
  const pct = el('th', 'cr-grid__col cr-grid__pct', '%');
  pct.scope = 'col';
  head.appendChild(pct);
  const cert = el('th', 'cr-grid__col cr-grid__cert', 'Cert');
  cert.scope = 'col';
  cert.title = 'Certificate';
  head.appendChild(cert);

  body.innerHTML = '';
  const byUnit = lessonsByUnit();

  for (const student of list) {
    const tr = el('tr');
    const name = el('th', 'cr-grid__who', student.displayName);
    name.scope = 'row';
    // Arrived on the live roster, progress not read yet. Said out loud rather
    // than shown as a row of zeroes, which is a different claim and one this
    // row cannot make yet.
    if (student.pending) name.appendChild(el('span', 'cr-grid__pending', 'just joined'));
    tr.appendChild(name);

    for (const col of cols) {
      // At unit granularity the cell carries how far through the unit they
      // are, not only which of the five states it is in. "Attempted" covers
      // one lesson and nine, which is most of what a teacher wants to know.
      const progress = scope === 'units'
        ? CORE.unitProgress(student.events, byUnit[col.key] || [], col.key)
        : null;
      const state = progress ? progress.state : stateFor(student, col);

      // The assignment overlay. Not a separate table: a teacher already reads
      // this grid, and an assigned-and-missed unit has to be visible where they
      // are already looking. Character as well as colour, for the printout.
      const overlay = overlayFor(student, col);

      const td = el('td', 'cr-cell cr-state--' + state
        + (overlay ? ' cr-assigned cr-assigned--' + overlay : ''));
      // Focusable and activatable from the keyboard, and it announces the
      // whole fact rather than leaving a screen reader to infer it from a
      // colour it cannot see.
      const button = el('button', 'cr-cell__btn');
      button.type = 'button';
      button.setAttribute(
        'aria-label',
        student.displayName + ', ' + col.full + ': ' + CORE.MASTERY_LABEL[state]
          + (progress ? ', ' + progress.percent + '% — ' + progress.summary : '')
          + (overlay ? ', assigned: ' + ASSIGN_LABEL[overlay] : '')
      );
      button.appendChild(el('span', 'cr-cell__mark',
        CORE.MASTERY_MARK[state] + (overlay ? ASSIGN_MARK[overlay] : '')));
      if (progress) {
        button.appendChild(el('span', 'cr-cell__pct', progress.percent + '%'));
      }
      button.appendChild(el('span', 'visually-hidden', CORE.MASTERY_LABEL[state]
        + (overlay ? '. Assigned: ' + ASSIGN_LABEL[overlay] : '')));
      button.addEventListener('click', () => openStudent(student, col));
      td.appendChild(button);
      tr.appendChild(td);
    }

    tr.appendChild(el('td', 'cr-grid__pct', CORE.percentComplete(student.events, byUnit) + '%'));

    // State only here. The decision lives in Certificates below, where there
    // is room to say what approving means; this cell is for reading across a
    // row, and carries a mark so it survives greyscale and a printout.
    const cstate = CORE.certificateState(student.certificate);
    const ctd = el('td', 'cr-grid__cert cr-cert--' + cstate);
    ctd.appendChild(el('span', 'cr-cert__mark', CORE.CERT_MARK[cstate]));
    ctd.appendChild(el('span', 'visually-hidden',
      'Certificate: ' + CORE.CERT_LABEL[cstate]));
    ctd.title = 'Certificate: ' + CORE.CERT_LABEL[cstate];
    tr.appendChild(ctd);
    body.appendChild(tr);
  }
}

function stat(dl, label, value, explainKey) {
  const wrap = el('div', 'cr-stat');
  const dt = el('dt');
  dt.appendChild(document.createTextNode(label));
  if (explainKey) {
    const info = el('button', 'cr-info', 'i');
    info.type = 'button';
    info.setAttribute('data-cr-info', explainKey);
    info.setAttribute('aria-label', 'How ' + label + ' is worked out');
    dt.appendChild(info);
  }
  wrap.appendChild(dt);
  wrap.appendChild(el('dd', null, value));
  dl.appendChild(wrap);
}

/* ---------------------------------------------------------- certificates */

/* The queue, and the two buttons that empty it.
 *
 * Only students who have got as far as finishing appear: a list of everyone
 * who has not is the progress grid, which is already on this page. Decided
 * rows stay, because a decision has to be reversible from where it was made --
 * a declined learner is approved from the same row once the work improves.
 */
function paintCertificates() {
  const section = $('[data-cr-certs]');
  const list = $('[data-cr-certs-list]');
  const empty = $('[data-cr-certs-empty]');
  if (!list) return;

  const queue = students.concat(Object.entries(certificates)
    .filter(([uid]) => !students.some((s) => s.uid === uid))
    .map(([uid, certificate]) => ({ uid,
      displayName: certificate.displayName || 'Former learner', certificate })));
  const rows = queue
    .map((s) => ({ student: s, state: CORE.certificateState(s.certificate) }))
    .filter((r) => r.state !== 'none')
    .sort((a, b) => CORE.CERT_ORDER[b.state] - CORE.CERT_ORDER[a.state]
      || String(a.student.displayName).localeCompare(String(b.student.displayName)));

  list.innerHTML = '';
  show(empty, rows.length === 0);
  if (section) show(section, true);

  /* The count on the shut header. A collapsed section that can accumulate
     work owed to a person has to say what it is holding, or hiding it means a
     student who finished the course waits on a teacher with no way to know. */
  const waiting = rows.filter((r) => r.state === 'pending').length;
  const badge = $('[data-cr-certs-count]');
  if (badge) {
    badge.textContent = waiting
      ? waiting + (waiting === 1 ? ' waiting' : ' waiting')
      : '';
    badge.classList.toggle('is-waiting', waiting > 0);
    show(badge, waiting > 0);
  }

  for (const { student, state } of rows) {
    const item = el('li', 'cr-cert-row cr-cert--' + state);

    const who = el('p', 'cr-cert-row__who');
    who.appendChild(el('strong', null, student.displayName));
    const pill = el('span', 'cr-cert-row__state');
    // Mark and word, never colour alone.
    pill.appendChild(el('span', 'cr-cert__mark', CORE.CERT_MARK[state]));
    pill.appendChild(el('span', null, ' ' + CORE.CERT_LABEL[state]));
    who.appendChild(pill);
    item.appendChild(who);

    const when = student.certificate || {};
    const asked = when.requestedAt
      ? 'Asked ' + new Date(when.requestedAt).toLocaleDateString() : '';
    const done = when.decidedAt
      ? ' · decided ' + new Date(when.decidedAt).toLocaleDateString() : '';
    if (asked) item.appendChild(el('p', 'cr-cert-row__when', asked + done));

    // Both buttons on every row, whatever the state: reversing a decision is
    // the same gesture as making it, and hiding the other half would mean a
    // declined learner could never be approved.
    const actions = el('p', 'cr-cert-row__do');
    for (const [approved, label] of [[true, 'Approve'], [false, 'Decline']]) {
      const btn = el('button', 'btn btn-ghost btn-small', label);
      btn.type = 'button';
      btn.setAttribute('aria-label',
        label + ' the certificate for ' + student.displayName);
      btn.disabled = deciding.has(student.uid);
      btn.addEventListener('click', () => decideCertificate(student, approved));
      actions.appendChild(btn);
    }
    item.appendChild(actions);
    list.appendChild(item);
  }
}

/* Painted first and reconciled after, so the row answers immediately. A failed
   write puts the old state back rather than leaving a decision on screen that
   never reached the database. */
async function decideCertificate(student, approved) {
  if (deciding.has(student.uid)) return;
  const before = Object.assign({}, student.certificate || {});
  deciding.add(student.uid);
  student.certificate = Object.assign({}, before,
    { approved, decidedAt: Date.now() });
  certificates[student.uid] = student.certificate;
  paintCertificates();
  paintGrid();
  paintAttention();

  try {
    await setCertificateDecision(student.uid, approved);
    if (window.PyUI) {
      window.PyUI.showToast(approved
        ? student.displayName + ' can now download their certificate.'
        : 'Held back. ' + student.displayName
          + ' can be approved from the same row once the work improves.');
    }
  } catch (e) {
    student.certificate = before;
    certificates[student.uid] = before;
    if (window.PyUI) window.PyUI.showToast('Could not save that decision. Please try again.');
  } finally {
    deciding.delete(student.uid);
    paintCertificates();
    paintGrid();
    paintAttention();
  }
}

function paintSummary() {
  const dl = $('[data-cr-summary]');
  if (!dl) return;
  dl.innerHTML = '';
  const s = CORE.classSummary(students, { now: Date.now(), lessonTitles: lessonTitles() });

  stat(dl, 'Students', String(s.students));
  stat(dl, 'Median unit reached', s.medianUnitReached ? 'Unit ' + s.medianUnitReached : '—',
    'medianUnit');
  stat(dl, 'Active this week', String(s.activeThisWeek), 'activeThisWeek');
  stat(dl, 'Hardest lesson',
    s.hardestLesson ? s.hardestLesson.title + ' (' + s.hardestLesson.averageAttempts + ' tries avg)' : '—',
    'hardestLesson');
  stat(dl, 'Most common error this week',
    s.commonError ? s.commonError.errorType + ' (' + s.commonError.count + ')' : '—',
    'commonError');
}

function paintUnitPicker() {
  const pick = $('[data-cr-unit-pick]');
  if (!pick || pick.options.length) return;
  for (let u = 1; u <= ((CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10); u += 1) {
    const option = el('option', null, 'Unit ' + u);
    option.value = String(u);
    pick.appendChild(option);
  }
}

function paintSwitcher() {
  const select = $('[data-cr-switcher]');
  if (!select) return;
  select.innerHTML = '';
  for (const klass of classes) {
    const option = el('option', null, klass.name + (klass.archived ? ' (archived)' : ''));
    option.value = klass.id;
    select.appendChild(option);
  }
  select.value = activeClassId || '';
  // One class is not a choice, so the control does not pretend to be one.
  select.hidden = classes.length < 2;
}

function paintAll() {
  const klass = classes.filter((c) => c.id === activeClassId)[0];
  const code = $('[data-cr-code]');
  if (code && klass) code.textContent = klass.joinCode || '------';
  const heroName = $('[data-cr-hero-name]');
  if (heroName && klass) heroName.textContent = klass.name || '';
  paintSwitcher();
  paintUnitPicker();
  paintKey();
  paintAssignBuilder();
  paintAssignments();
  paintAccess();
  paintSolutions();
  paintRetakes();
  paintTestGate();
  fillPoolPicker();
  paintTestResults();
  paintAttention();
  paintView();
  paintRoster();
  paintStudentPicker();
  paintGrid();
  paintSummary();
  paintCertificates();
  paintTeachers();

  const archiveBtn = $('[data-cr-archive]');
  if (archiveBtn && klass) {
    archiveBtn.textContent = klass.archived ? 'Reopen class' : 'Archive class';
  }
}

/* A filename a teacher can find again, from a class name they chose. */
function slug(name) {
  return String(name || 'class')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'class';
}

function paintTeachers() {
  const list = $('[data-cr-teachers]');
  const klass = classes.filter((c) => c.id === activeClassId)[0];
  if (!list || !klass) return;
  list.innerHTML = '';
  const user = currentUser();
  for (const uid of klass.teacherUids || []) {
    const item = el('li', 'cr-teacher');
    item.textContent = uid === (user && user.uid) ? uid + ' (you)' : uid;
    if (uid !== (user && user.uid)) {
      const remove = el('button', 'btn btn-ghost btn-small', 'Remove co-teacher');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove co-teacher ' + uid);
      remove.addEventListener('click', async () => {
        const error = $('[data-cr-share-error]');
        show(error, false);
        remove.disabled = true;
        try {
          await removeCoTeacher(klass.id, uid);
          klass.teacherUids = klass.teacherUids.filter((id) => id !== uid);
          paintTeachers();
        } catch (err) {
          remove.disabled = false;
          if (error) {
            error.textContent = 'Could not remove that co-teacher. Please try again.';
            show(error, true);
          }
        }
      });
      item.appendChild(remove);
    }
    list.appendChild(item);
  }

  // Not work owed to anyone, so this one is stated rather than flagged: it
  // answers "who else can see this class" without opening the section.
  const others = (klass.teacherUids || []).length - 1;
  const badge = $('[data-cr-teachers-count]');
  if (badge) {
    badge.textContent = others === 1 ? '1 co-teacher' : others + ' co-teachers';
    show(badge, others > 0);
  }
}

/* ------------------------------------------------------------------ quiz */

/* Building a quiz from the bank.
 *
 * No authoring UI: a teacher picks from questions already written for that
 * unit. There are fifty authored MCQs per unit for all ten units, plus the
 * newer kinds where they exist, and that is a real feature on day one with no
 * content work and no new storage. The case is argued at length in
 * docs/superpowers/specs/2026-08-31-teacher-assignable-quizzes-design.md;
 * authoring is a coherent second feature, not a smaller version of this one.
 */
let quizBank = [];

function quizUnit() {
  const select = $('[data-cr-quiz-unit]');
  const value = select ? Number(select.value) : 0;
  return Number.isInteger(value) && value >= 1 ? value : 0;
}

function chosenQuestionIds() {
  return $$('[data-cr-quiz-q]:checked').map((b) => b.value);
}

function readQuizDraft() {
  const unit = quizUnit();
  if (!unit) return null;
  const questionIds = chosenQuestionIds();
  // No questions ticked reads as "no quiz", not as an error: a teacher who
  // opened the unit picker to look and then assigned units instead should not
  // be stopped by a fieldset they abandoned.
  if (!questionIds.length) return null;
  return {
    unit,
    questionIds,
    passMark: Number(($('[data-cr-quiz-pass]') || {}).value) || 70,
    attempts: Number(($('[data-cr-quiz-attempts]') || {}).value) || 0,
  };
}

function paintQuizCount() {
  const node = $('[data-cr-quiz-count]');
  if (!node) return;
  const n = chosenQuestionIds().length;
  const max = (window.PyPathQuizBank && window.PyPathQuizBank.MAX_QUESTIONS) || 25;
  node.textContent = n === 0
    ? 'No questions picked yet, so no quiz will be set.'
    : n + (n === 1 ? ' question picked.' : ' questions picked.')
      + (n > max ? ' That is more than the ' + max + ' a quiz can hold.' : '');
  node.classList.toggle('is-over', n > max);
}

function resetQuizPicker() {
  const select = $('[data-cr-quiz-unit]');
  if (select) select.value = '';
  const list = $('[data-cr-quiz-list]');
  if (list) list.innerHTML = '';
  show($('[data-cr-quiz-body]'), false);
  paintQuizCount();
}

async function paintQuizPicker() {
  const BANK = window.PyPathQuizBank;
  const list = $('[data-cr-quiz-list]');
  const body = $('[data-cr-quiz-body]');
  if (!BANK || !list) return;

  const unit = quizUnit();
  show(body, unit > 0);
  if (!unit) { list.innerHTML = ''; paintQuizCount(); return; }

  list.innerHTML = '';
  list.appendChild(el('p', 'cr-empty-note', 'Loading the questions for that unit…'));
  quizBank = BANK.live(await BANK.load(unit));
  list.innerHTML = '';

  const kinds = $('[data-cr-quiz-kinds]');
  if (kinds) {
    // Said up front rather than left to be discovered by scrolling: only some
    // units have matching and ordering questions authored yet.
    kinds.textContent = quizBank.length
      ? 'Unit ' + unit + ' offers ' + BANK.kindsIn(quizBank)
        .map((k) => BANK.KIND_LABEL[k].toLowerCase()).join(', ') + '.'
      : 'No questions are authored for Unit ' + unit + ' yet.';
  }

  quizBank.forEach((question) => {
    const row = el('label', 'cr-quiz__row');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = question.id;
    box.setAttribute('data-cr-quiz-q', '');
    row.appendChild(box);

    const text = el('span', 'cr-quiz__text');
    const kind = window.PyPathQuestions
      ? window.PyPathQuestions.kindOfQuestion(question) : 'mcq';
    text.appendChild(el('span', 'cr-quiz__kind', BANK.KIND_LABEL[kind]));
    // First line only: a prompt with a code block in it would otherwise make
    // one row as tall as the picker.
    text.appendChild(el('span', 'cr-quiz__prompt',
      String(question.prompt || '').split('\n')[0]));
    row.appendChild(text);
    list.appendChild(row);
  });

  paintQuizCount();
}

function openStudentByUid(uid) {
  const student = students.filter((s) => s.uid === uid)[0];
  if (student) openStudent(student, null);
}

/* The student record is loaded the first time a teacher opens one, not with
   the page: it and the test-paper viewer it uses are ~30KB a teacher who only
   glances at the roster never needs, and the page's critical-path budget
   (scripts/verify-perf-budget.mjs) is 1000KB. Importing it registers its
   listener, so the event below is heard. Still module-only, so an old browser
   skips it exactly as it skipped the script tag. */
let detailLoading = null;
function loadStudentDetail() {
  if (!detailLoading) {
    detailLoading = import('/assets/js/student-detail.js').catch((err) => {
      detailLoading = null;
      throw err;
    });
  }
  return detailLoading;
}

async function openStudent(student, column) {
  try {
    await loadStudentDetail();
  } catch (e) {
    const error = $('[data-cr-assign-list-error]');
    if (error) {
      error.textContent = 'Could not open that student. Check your connection and try again.';
      show(error, true);
    }
    return;
  }
  document.dispatchEvent(new CustomEvent('pypath:classroom-student', {
    detail: {
      classId: activeClassId,
      uid: student.uid,
      // A username, never a legal name -- it is the only name this feature
      // ever holds.
      displayName: student.displayName,
      column,
    },
  }));
}

/* ---------------------------------------------------------------- events */

function explain(key) {
  const panel = $('[data-cr-explain]');
  const body = $('[data-cr-explain-body]');
  if (!panel || !body) return;
  body.textContent = CORE.EXPLANATIONS[key] || CORE.EXPLANATIONS.trust;
  show(panel, true);
  const close = $('[data-cr-explain-close]');
  if (close) close.focus();
}

/* Writes the mode and the tick list together, because they are one setting.
   Saving the mode without the list would briefly leave a class in "by hand"
   with nothing but unit 1 open. */
async function saveAccess() {
  const error = $('[data-cr-access-error]');
  show(error, false);
  const picked = $('input[name="cr-lock-mode"]:checked');
  const mode = picked ? picked.value : 'sequential';
  const units = $$('[data-cr-access-unit]:checked').map((b) => Number(b.value));

  try {
    const result = await setLockPolicy(activeClassId, mode, units);
    const klass = classes.filter((c) => c.id === activeClassId)[0];
    if (klass) {
      klass.lockMode = result.mode;
      klass.manualUnlocks = result.manualUnlocks;
    }
    paintAccess();
    saved('Saved. ' + ({
      sequential: 'Units open in order.',
      manual: 'Open units: ' + [1].concat(result.manualUnlocks.filter((u) => Number(u) !== 1)).join(', ') + '.',
      free: 'Every unit is open.',
    })[result.mode]);
  } catch (err) {
    if (error) {
      error.textContent = 'Could not save that. Check your connection and try again.';
      show(error, true);
    }
  }
}

/* The guide stays folded once a teacher folds it. Per-browser on purpose: it
   is a convenience, and storage that throws (private mode, blocked site data)
   just leaves it open, which is the safe default. */
const GUIDE_KEY = 'pypath-cr-guide-closed';
function wireGuide() {
  const guide = $('[data-cr-guide]');
  if (!guide) return;
  try { if (localStorage.getItem(GUIDE_KEY) === '1') guide.open = false; } catch (e) {}
  guide.addEventListener('toggle', () => {
    try { localStorage.setItem(GUIDE_KEY, guide.open ? '0' : '1'); } catch (e) {}
  });
}

function wire() {
  wireGuide();
  document.addEventListener('click', (e) => {
    const info = e.target.closest && e.target.closest('[data-cr-info]');
    if (info) {
      explain(info.getAttribute('data-cr-info'));
      return;
    }
    if (e.target.closest && e.target.closest('[data-cr-explain-close]')) {
      show($('[data-cr-explain]'), false);
    }
  });

  // Escape closes the explanation, as it does for every other dialog here.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') show($('[data-cr-explain]'), false);
  });

  /* One delegated listener rather than one per row: the roster is rebuilt on
     every live-roster snapshot, and re-binding forty buttons each time is work
     nobody sees. */
  document.addEventListener('click', (e) => {
    const target = e.target.closest && e.target.closest('[data-cr-roster-sort]');
    if (target) {
      const key = target.getAttribute('data-cr-roster-sort');
      // Same column again reverses it; a new column starts in the direction
      // that answers the question -- names A-Z, everything else worst first,
      // because nobody opens this to find who is doing best.
      if (rosterSort.key === key) rosterSort.dir = -rosterSort.dir;
      else rosterSort = { key, dir: key === 'name' ? 1 : -1 };
      paintRoster();
      return;
    }
    const open = e.target.closest && e.target.closest('[data-cr-open-student]');
    if (open) openStudentByUid(open.getAttribute('data-cr-open-student'));
  });

  $$('input[name="cr-view"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      view = radio.value;
      paintView();
    });
  });

  const picker = $('[data-cr-student-pick]');
  if (picker) {
    picker.addEventListener('change', () => {
      if (!picker.value) return;
      openStudentByUid(picker.value);
      // Reset, so choosing the same student twice in a row opens them twice.
      picker.value = '';
    });
  }

  const solutions = $('[data-cr-show-solutions]');
  if (solutions) {
    solutions.addEventListener('change', async () => {
      const error = $('[data-cr-solutions-error]');
      show(error, false);
      const want = solutions.checked;
      try {
        const result = await setShowSolutions(activeClassId, want);
        const klass = classes.filter((c) => c.id === activeClassId)[0];
        if (klass) klass.showSolutions = result;
        saved(result ? 'Saved. Students can reveal answers.' : 'Saved. Answers are hidden from students.');
      } catch (err) {
        // Put the box back where it was: a tick that did not save is a tick
        // that says students can see something they cannot.
        solutions.checked = !want;
        if (error) {
          error.textContent = 'Could not save that. Check your connection and try again.';
          show(error, true);
        }
      }
    });
  }

  const retakes = $('[data-cr-max-attempts]');
  if (retakes) {
    retakes.addEventListener('change', async () => {
      const error = $('[data-cr-retakes-error]');
      show(error, false);
      const before = (() => {
        const klass = classes.filter((c) => c.id === activeClassId)[0];
        const POLICY = window.PyPathPolicy;
        const cap = klass && POLICY ? POLICY.normalizeAttemptCap(klass.maxTestAttempts) : null;
        return cap === null ? '' : String(cap);
      })();
      try {
        const result = await setMaxTestAttempts(activeClassId, retakes.value || null);
        const klass = classes.filter((c) => c.id === activeClassId)[0];
        if (klass) klass.maxTestAttempts = result;
        saved(result ? 'Saved. ' + result + (result === 1 ? ' attempt' : ' attempts') + ' per test.'
          : 'Saved. Unlimited attempts.');
      } catch (err) {
        // Put it back. A limit that did not save is a limit a teacher believes
        // is in force and is not.
        retakes.value = before;
        if (error) {
          error.textContent = 'Could not save that. Check your connection and try again.';
          show(error, true);
        }
      }
    });
  }

  const switcher = $('[data-cr-switcher]');
  if (switcher) {
    switcher.addEventListener('change', async () => {
      // Torn down before the await, not after: the old class's listener is
      // live for as long as that load takes, and a fire during it would merge
      // the previous class's roster into the one being switched to.
      stopWatchingRoster();
      activeClassId = switcher.value;
      // Same fallback as the first load: a failed read must not leave the
      // previous class's roster painted under the new class's name.
      students = await loadClassData(activeClassId).catch(() => []);
      assignments = await readAssignments(activeClassId).catch(() => []);
      scopeAssignment = assignments.length ? assignments[0].id : null;
      paintAll();
      watchActiveRoster(activeClassId);
    });
  }

  $$('input[name="cr-scope"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      scope = radio.value;
      const pick = $('[data-cr-unit-pick]');
      if (pick) pick.disabled = scope !== 'lessons';
      const assignPick = $('[data-cr-assign-pick]');
      if (assignPick) assignPick.disabled = scope !== 'assignment';
      paintGrid();
    });
  });

  const assignPick = $('[data-cr-assign-pick]');
  if (assignPick) {
    assignPick.addEventListener('change', () => {
      scopeAssignment = assignPick.value;
      paintGrid();
    });
  }

  const lessonUnit = $('[data-cr-assign-lesson-unit]');
  if (lessonUnit) {
    lessonUnit.addEventListener('change', () => paintAssignLessons(lessonUnit.value));
  }

  const assignForm = $('[data-cr-assign-form]');
  if (assignForm) {
    assignForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const button = assignForm.querySelector('button[type="submit"]');
      if (button && button.disabled) return;
      const error = $('[data-cr-assign-error]');
      show(error, false);

      const title = $('#cr-assign-title').value;
      const raw = $('#cr-assign-due').value;
      /* A date input gives a calendar day. Work due "on Friday" is due at the
         END of Friday -- and end of Friday WHERE is the part that used to be
         accidental. new Date(raw + 'T23:59:59') has no zone suffix and is
         parsed in the browser's zone, so a co-teacher in Los Angeles setting
         the same date as their colleague in New York set a deadline three
         hours later, and neither was told. It is now the end of that day in
         the CLASS's zone, for everyone who sets it. */
      const due = raw ? CORE.endOfDayIn(raw, classTimezone()) : 0;

      const units = $$('[data-cr-assign-unit]:checked').map((b) => Number(b.value));
      const lessonPaths = $$('[data-cr-assign-lesson]:checked').map((b) => b.value);
      const quiz = readQuizDraft();

      if (button) button.disabled = true;
      try {
        await createAssignment(activeClassId, { title, dueAt: due, units, lessonPaths, quiz });
        assignments = await readAssignments(activeClassId).catch(() => []);
        assignForm.reset();
        $$('[data-cr-assign-unit], [data-cr-assign-lesson]').forEach((b) => { b.checked = false; });
        resetQuizPicker();
        const panel = assignForm.closest('details');
        if (panel) panel.open = false;
        paintAssignments();
        paintGrid();
      } catch (err) {
        if (error) {
          error.textContent = err && err.message ? err.message : 'Could not set that work.';
          show(error, true);
        }
      } finally {
        if (button) button.disabled = false;
      }
    });
  }

  const quizUnitSelect = $('[data-cr-quiz-unit]');
  if (quizUnitSelect) {
    const total = (CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10;
    for (let n = 1; n <= total; n += 1) {
      const option = el('option', null, 'Unit ' + n);
      option.value = String(n);
      quizUnitSelect.appendChild(option);
    }
    quizUnitSelect.addEventListener('change', () => { paintQuizPicker(); });
  }

  const quizList = $('[data-cr-quiz-list]');
  if (quizList) quizList.addEventListener('change', paintQuizCount);

  $$('input[name="cr-lock-mode"]').forEach((radio) => {
    radio.addEventListener('change', () => saveAccess());
  });

  $$('input[name="cr-test-gate"]').forEach((radio) => {
    radio.addEventListener('change', () => saveTestGate());
  });

  document.addEventListener('change', (e) => {
    if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-cr-test-unit')) {
      saveTestGate();
    }
  });

  const poolPick = $('[data-cr-pool-unit]');
  if (poolPick) poolPick.addEventListener('change', () => { paintPool(); });

  document.addEventListener('change', (e) => {
    if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-cr-access-unit')) {
      saveAccess();
    }
  });

  const pick = $('[data-cr-unit-pick]');
  if (pick) {
    pick.addEventListener('change', () => {
      scopeUnit = Number(pick.value) || 1;
      paintGrid();
    });
  }

  const sort = $('[data-cr-sort]');
  if (sort) {
    sort.addEventListener('change', () => {
      sortBy = sort.value;
      paintGrid();
    });
  }

  /* The join code on the board: filled from the class on screen at the moment
     it opens, so switching class and reopening shows the right code. */
  const boardOpen = $('[data-cr-board-open]');
  const board = $('[data-cr-board]');
  if (boardOpen && board && typeof board.showModal === 'function') {
    boardOpen.addEventListener('click', () => {
      const klass = classes.filter((c) => c.id === activeClassId)[0];
      if (!klass) return;
      $('[data-cr-board-code]').textContent = klass.joinCode || '------';
      $('[data-cr-board-class]').textContent = klass.name || 'Your class';
      board.showModal();
    });
    // Back to the button that opened it, for a keyboard user.
    board.addEventListener('close', () => boardOpen.focus());
    // A click on the backdrop closes it, as a projected overlay should.
    board.addEventListener('click', (e) => { if (e.target === board) board.close(); });
  } else if (boardOpen) {
    boardOpen.hidden = true;
  }

  const copy = $('[data-cr-copy]');
  if (copy) {
    copy.addEventListener('click', async () => {
      const klass = classes.filter((c) => c.id === activeClassId)[0];
      if (!klass) return;
      try {
        await navigator.clipboard.writeText(klass.joinCode);
        copy.textContent = 'Copied';
        setTimeout(() => { copy.textContent = 'Copy'; }, 2000);
      } catch (err) {
        // Clipboard access can be refused; the code is on screen either way.
      }
    });
  }

  const print = $('[data-cr-print]');
  if (print) print.addEventListener('click', () => window.print());

  const exportBtn = $('[data-cr-export]');
  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      await ensureExport();
      const klass = classes.filter((c) => c.id === activeClassId)[0];
      const csv = window.PyPathExport.masteryCsv(sortedStudents(), {
        lessonsByUnit: lessonsByUnit(),
        totalUnits: (CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10,
        assignments,
        lessonTitles: lessonTitles(),
        now: Date.now(),
      });
      // Built and downloaded in the browser; the export never leaves the
      // teacher's machine.
      window.PyPathExport.download(
        'pypath-' + slug(klass ? klass.name : 'class') + '.csv', csv
      );
    });
  }

  /* The .xlsx download. Same rows as the CSV button above, same class, three
     sheets instead of one flat table -- see masteryWorkbook() for why that is
     worth a second button rather than replacing the first. CSV stays because
     it is the format another program can definitely read. */
  const xlsxBtn = $('[data-cr-export-xlsx]');
  if (xlsxBtn) {
    xlsxBtn.addEventListener('click', async () => {
      await ensureExport();
      const klass = classes.filter((c) => c.id === activeClassId)[0];
      const bytes = window.PyPathExport.masteryWorkbook(sortedStudents(), {
        lessonsByUnit: lessonsByUnit(),
        totalUnits: (CURRICULUM && CURRICULUM.TOTAL_UNITS) || 10,
        assignments,
        lessonTitles: lessonTitles(),
        now: Date.now(),
      });
      // Built and downloaded in the browser; the export never leaves the
      // teacher's machine.
      window.PyPathExport.download(
        'pypath-' + slug(klass ? klass.name : 'class') + '.xlsx',
        bytes,
        window.PyPathXlsx.MIME
      );
    });
  }

  const digestBtn = $('[data-cr-digest]');
  if (digestBtn) {
    digestBtn.addEventListener('click', async () => {
      await ensureExport();
      const klass = classes.filter((c) => c.id === activeClassId)[0];
      const text = window.PyPathExport.digest(students, {
        now: Date.now(),
        lessonTitles: lessonTitles(),
        className: klass ? klass.name : 'Class',
      });
      const field = $('[data-cr-digest-text]');
      if (field) field.value = text;
      show($('[data-cr-digest-section]'), true);
      if (field) field.focus();
    });
  }

  const digestCopy = $('[data-cr-digest-copy]');
  if (digestCopy) {
    digestCopy.addEventListener('click', async () => {
      const field = $('[data-cr-digest-text]');
      if (!field) return;
      try {
        await navigator.clipboard.writeText(field.value);
        digestCopy.textContent = 'Copied';
        setTimeout(() => { digestCopy.textContent = 'Copy'; }, 2000);
      } catch (err) {
        // The text is selectable on screen either way.
        field.select();
      }
    });
  }

  const archive = $('[data-cr-archive]');
  if (archive) {
    archive.addEventListener('click', async () => {
      const klass = classes.filter((c) => c.id === activeClassId)[0];
      if (!klass) return;
      const note = $('[data-cr-purge-note]');
      show(note, false);
      archive.disabled = true;
      try {
        await setArchived(klass.id, !klass.archived);
        const user = currentUser();
        if (user) classes = await classesFor(user.uid);
        paintAll();
      } catch (err) {
        if (note) {
          note.textContent = 'Could not change the archive setting. Please try again.';
          show(note, true);
        }
      } finally {
        archive.disabled = false;
      }
    });
  }

  const purge = $('[data-cr-purge]');
  if (purge) {
    purge.addEventListener('click', async () => {
      const note = $('[data-cr-purge-note]');
      // Two presses, because this deletes a year of a class's records and
      // there is no undo.
      if (purge.dataset.confirming !== 'yes') {
        purge.dataset.confirming = 'yes';
        purge.textContent = 'Confirm: delete all records';
        return;
      }
      purge.textContent = 'Purge archived class';
      delete purge.dataset.confirming;
      try {
        const counts = await purgeArchivedClass(activeClassId);
        if (note) {
          note.textContent = 'Deleted records for ' + counts.students + ' student(s).';
          show(note, true);
        }
        students = await loadClassData(activeClassId).catch(() => []);
        paintAll();
      } catch (err) {
        if (note) {
          note.textContent = err && err.code === 'not-archived'
            ? 'Archive the class first.'
            : 'Could not purge the class. Records older than a year can be purged once it is archived.';
          show(note, true);
        }
      }
    });
  }

  const share = $('[data-cr-share]');
  if (share) {
    share.addEventListener('submit', async (e) => {
      e.preventDefault();
      const error = $('[data-cr-share-error]');
      show(error, false);
      const field = $('#cr-coteacher');
      const uid = field.value.trim();
      if (!uid || !activeClassId) return;
      try {
        await addCoTeacher(activeClassId, uid);
        const user = currentUser();
        if (user) classes = await classesFor(user.uid);
        field.value = '';
        paintTeachers();
      } catch (err) {
        if (error) {
          error.textContent = 'Could not add that account. Check the id and try again.';
          show(error, true);
        }
      }
    });
  }

  const newClass = $('[data-cr-new-class]');
  if (newClass) {
    newClass.addEventListener('click', () => {
      show($('[data-cr-view="empty"]'), true);
      const field = $('#cr-class-name');
      if (field) field.focus();
    });
  }

  const form = $('[data-cr-create]');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const user = currentUser();
      const error = $('[data-cr-create-error]');
      show(error, false);
      if (!user) return;
      const name = $('#cr-class-name').value.trim();
      try {
        const made = await createClass(user.uid, name);
        classes = await classesFor(user.uid);
        stopWatchingRoster();
        activeClassId = made.classId;
        students = await loadClassData(activeClassId);
        assignments = await readAssignments(activeClassId);
        scopeAssignment = null;
        show($('[data-cr-view="empty"]'), false);
        show($('[data-cr-view="class"]'), true);
        paintAll();
        watchActiveRoster(activeClassId);
      } catch (err) {
        if (error) {
          error.textContent = 'Could not create the class. Please try again.';
          show(error, true);
        }
      }
    });
  }
}

/* ------------------------------------------------------------------ boot */

async function boot(user) {
  const root = $('[data-cr-root]');
  if (!root || !CORE) return;

  if (!user) {
    show(root, false);
    return;
  }

  /* Asked before anything is created. Below, a signed-in visitor with no
     classes gets one made for them, and createClass writes role: 'teacher'
     onto their own account -- so without this check any student who opened
     /classroom.html was quietly turned into a teacher and handed a classroom.
     classroom-page.js asks the same question to choose which state of the page
     to show, but the two run independently and its answer never reached here. */
  let profile = {};
  try {
    profile = await readProfile(user.uid);
  } catch (e) {
    // An unreadable profile is not permission to assume the generous answer.
    show(root, false);
    return;
  }
  if (!ROLES || ROLES.normalizeRole(profile.role) !== 'teacher') {
    show(root, false);
    return;
  }

  show(root, true);
  root.setAttribute('aria-busy', 'true');
  await loadManifest();

  try {
    classes = await classesFor(user.uid);
  } catch (e) {
    classes = [];
  }

  /* A teacher with no class is a dead end, and it does not look like one.
     Assignments and unit access live inside a class, so with none they stay
     hidden, and the page reads as though the features are missing rather than
     as though there is nothing yet to attach them to.

     Becoming a teacher now creates a class, but every teacher who did so
     before that landed here with none, so the gap is closed on arrival too.
     Named "My class" and renameable, which is a better first run than a form
     nobody knew to look for. */
  if (!classes.length) {
    try {
      const made = await createClass(user.uid, 'My class');
      classes = await classesFor(user.uid);
      if (!classes.length && made) classes = [{ id: made.classId, name: made.name,
        joinCode: made.joinCode, teacherUids: [user.uid], archived: false }];
    } catch (e) {
      // Offline, or the write was refused. The create form below is still
      // there and still works, so this is a worse first run rather than a
      // broken one.
    }
  }

  if (!classes.length) {
    show($('[data-cr-view="empty"]'), true);
    show($('[data-cr-view="class"]'), false);
    root.setAttribute('aria-busy', 'false');
    return;
  }

  activeClassId = classes[0].id;
  students = await loadClassData(activeClassId).catch(() => []);
  assignments = await readAssignments(activeClassId).catch(() => []);
  scopeAssignment = assignments.length ? assignments[0].id : null;

  /* The unlock list the events rule reads, brought up to date.
   *
   * It is maintained on every assignment write, so this is only ever a no-op
   * or a backfill -- and the backfill is the point. A class that has not had
   * an assignment touched since this shipped has no stored list, and until it
   * does the rule cannot see its assignment unlocks and deliberately permits
   * everything. This is where that ends, on the first dashboard load, without
   * asking the teacher to do anything. Never awaited into the render path and
   * never fatal: a failure leaves the class exactly as permissive as it was. */
  refreshAssignmentUnlocks(activeClassId, assignments).catch(() => {});
  show($('[data-cr-view="empty"]'), false);
  show($('[data-cr-view="class"]'), true);
  paintAll();
  // After the full load, so the first snapshot merges into real progress data
  // rather than replacing it with placeholders.
  watchActiveRoster(activeClassId);
  root.setAttribute('aria-busy', 'false');
}

wire();

document.addEventListener('pypath:auth', (e) => {
  boot(e.detail && e.detail.user).catch(() => {});
});

export { boot, paintAll };
