/* PyPath — what a student's class has asked of them, on their own page.
 *
 * The data was already theirs to read. firestore.rules lets an enrolled
 * student read classes/{classId}/assignments -- its own comment says this is
 * so "their own page shows what is due" -- and lets them read their own event
 * log under isOwner. Both halves existed; nothing rendered them, so a teacher
 * could set work and the students it was set for had no way to find out.
 *
 * Every judgement here is classroom-core.js's. assignmentStatus() takes one
 * student's events and returns the state and the day count, and it already
 * resolves each part to a unit name or a lesson title rather than a path, so
 * the teacher's view of an assignment and the student's cannot drift into
 * describing the same row two different ways. Nothing is recomputed locally.
 */
import { currentUser } from '/assets/js/auth.js';
import { loadMembership, currentClassId } from '/assets/js/membership.js';
import { readAssignments, readEvents, readClass, isEnrolled } from '/assets/js/classroom-store.js';

const CORE = window.PyPathClassroom;

const $ = (sel) => document.querySelector(sel);

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function show(node, visible) {
  if (node) node.hidden = !visible;
}

let manifest = null;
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

function lessonsByUnit() {
  const out = {};
  for (const lesson of (manifest && manifest.lessons) || []) {
    (out[lesson.unit] = out[lesson.unit] || []).push(lesson.path);
  }
  return out;
}

function lessonTitles() {
  const out = {};
  for (const lesson of (manifest && manifest.lessons) || []) out[lesson.path] = lesson.title;
  return out;
}

/* The same five states the teacher's dashboard uses, said to the person who
   has to act on them rather than about them. "Overdue" is a fact about the
   work; "Due today" is the one that changes what someone does next. */
const STATE_LABEL = {
  'done-on-time': 'Done',
  'done-late': 'Done, handed in late',
  'not-due': 'Not due yet',
  overdue: 'Overdue',
  expired: 'Too old to check',
};

const STATE_MARK = {
  'done-on-time': '+',
  'done-late': '~',
  'not-due': '·',
  overdue: '!',
  expired: '?',
};

function dueWords(dueAt, state, now) {
  if (!dueAt) return 'No due date';
  const day = 24 * 60 * 60 * 1000;
  const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(dueAt) - midnight(now)) / day);
  const date = new Date(dueAt).toLocaleDateString(undefined,
    { weekday: 'short', month: 'short', day: 'numeric' });
  if (state === 'done-on-time' || state === 'done-late' || state === 'expired') {
    return 'Was due ' + date;
  }
  if (days === 0) return 'Due today, ' + date;
  if (days === 1) return 'Due tomorrow, ' + date;
  if (days > 1) return 'Due in ' + days + ' days, ' + date;
  if (days === -1) return 'Was due yesterday, ' + date;
  return 'Was due ' + Math.abs(days) + ' days ago, ' + date;
}

const OPEN = (state) => state === 'overdue' || state === 'not-due';

/* Where a part of an assignment lives. A quiz part is the one that needs the
   assignment's own id in the URL, because unlike a unit or a lesson it has no
   page of its own to link to -- and an assignment a student cannot reach is
   the failure dcc32f6 already fixed once. */
function partHref(part) {
  return part.kind === 'quiz'
    ? '/quiz.html?a=' + encodeURIComponent(part.assignmentId)
    : part.kind === 'unit' ? '/units/unit-' + part.unit + '.html' : part.path;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function tick() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M5 12.5l4.2 4.2L19 7');
  svg.appendChild(path);
  return svg;
}

/* One assignment as a card: a calendar block with the due date on the left,
   then the title and its state, when it is due, and its parts as chips that
   link to where each one is done. Open work ends in one button that goes to
   the first part not yet done. The parts are listed by name because "Unit 3"
   and "Loops and conditionals" are what a student was told to do, and a path
   is not. */
function row(assignment, status, now, closed) {
  const item = el('li', 'sw-item ak-frame ak-frame-tile/tile sw-item--' + status.state);
  const dueAt = CORE.toMillis(assignment.dueAt);

  const date = el('div', 'sw-date');
  date.setAttribute('aria-hidden', 'true');
  if (dueAt) {
    const d = new Date(dueAt);
    date.appendChild(el('span', 'sw-date__mon', d.toLocaleDateString(undefined, { month: 'short' })));
    date.appendChild(el('span', 'sw-date__day', String(d.getDate())));
  } else {
    date.appendChild(el('span', 'sw-date__day', '—'));
  }
  item.appendChild(date);

  const body = el('div', 'sw-item__body');
  const head = el('div', 'sw-item__head');
  head.appendChild(el('h3', 'sw-item__title', assignment.title));

  const state = el('p', 'sw-item__state');
  // Mark and word together, for the same reason the mastery grid does it: this
  // has to survive greyscale and a printout, and colour is never the only
  // thing carrying a meaning.
  state.appendChild(el('span', 'sw-item__mark', STATE_MARK[status.state]));
  state.appendChild(el('span', null, ' ' + STATE_LABEL[status.state]
    + (status.state === 'done-late' && status.daysLate
      ? ' by ' + status.daysLate + (status.daysLate === 1 ? ' day' : ' days') : '')));
  head.appendChild(state);
  body.appendChild(head);

  body.appendChild(el('p', 'sw-item__due', dueWords(dueAt, status.state, now)));

  const parts = el('ul', 'sw-parts');
  for (const part of status.parts || []) {
    const li = el('li', 'sw-part' + (part.done ? ' is-done' : ''));
    const link = el('a', 'sw-part__link route');
    link.href = partHref(part);
    const mark = el('span', 'sw-part__mark');
    if (part.done) mark.appendChild(tick());
    link.appendChild(mark);
    link.appendChild(el('span', null, part.title));
    link.appendChild(el('span', 'visually-hidden', part.done ? ' — done' : ' — not done yet'));
    li.appendChild(link);
    parts.appendChild(li);
  }
  body.appendChild(parts);

  // Said here as well as on the quiz page, so a student is not sent to a page
  // only to be told it is shut.
  if (assignment.quiz && assignment.closed === true) {
    body.appendChild(el('p', 'sw-item__note',
      'Your teacher has closed this quiz for now. Anything you already handed '
      + 'in still counts.'));
  }

  if (status.state === 'expired') {
    body.appendChild(el('p', 'sw-item__note',
      'This was due long enough ago that the activity records it would be '
      + 'checked against have been deleted. That is not the same as nobody '
      + 'having done it, so nothing is shown either way.'));
  }
  item.appendChild(body);

  // One clear next step for work still owed: the first part not yet done.
  // Not for a closed class either: the term is over and nothing can be handed in.
  const next = OPEN(status.state) && !closed && !(assignment.quiz && assignment.closed === true)
    ? (status.parts || []).find((part) => !part.done) : null;
  if (next) {
    const started = (status.parts || []).some((part) => part.done);
    const go = el('a', 'btn btn-primary sw-item__go route', started ? 'Continue' : 'Start');
    go.href = partHref(next);
    go.setAttribute('aria-label', (started ? 'Continue ' : 'Start ') + assignment.title);
    item.appendChild(go);
  }

  return item;
}

/* Tells the top of the page what this panel found, so the class name and the
   count of work due sit in the summary a student reads first. */
function announce(detail) {
  document.dispatchEvent(new CustomEvent('pypath:class-work', { detail }));
}

/* Where a completion time comes from, said once. The teacher's side already
   explains this in EXPLANATIONS.assignmentLate; a student reading that a piece
   of work is late deserves the same account of how that was decided, not a
   shorter one that implies more certainty. */
const HOW_LATE_IS_DECIDED =
  'Done means this site saw the work pass, stamped with server time when it '
  + 'arrived, so the date holds even if your own clock is wrong. If something '
  + 'here looks wrong, tell your teacher: they can see the same dates you can.';

async function paint(uid, classId) {
  const section = $('[data-sw]');
  const list = $('[data-sw-list]');
  const empty = $('[data-sw-empty]');
  const none = $('[data-sw-none]');
  if (!section || !list) return;

  const [assignments, events] = await Promise.all([
    readAssignments(classId).catch(() => []),
    readEvents(classId, uid, 500).catch(() => []),
  ]);

  const klass = await readClass(classId).catch(() => null);
  const who = $('[data-sw-class]');
  if (who) who.textContent = klass && klass.name ? klass.name : 'your class';

  const now = Date.now();
  const opts = { now, lessonsByUnit: lessonsByUnit(), lessonTitles: lessonTitles() };

  const rows = assignments
    .map((a) => ({ a, status: CORE.assignmentStatus(a, events, opts) }))
    // What is still owed first, then what is finished. Within each, soonest
    // due first: a list ordered by when it was set is ordered by something the
    // reader does not care about.
    .sort((x, y) => {
      const openX = x.status.state === 'overdue' || x.status.state === 'not-due';
      const openY = y.status.state === 'overdue' || y.status.state === 'not-due';
      if (openX !== openY) return openX ? -1 : 1;
      return CORE.toMillis(x.a.dueAt) - CORE.toMillis(y.a.dueAt);
    });

  // Owed work in the main list; finished (and too-old-to-check) work folded
  // into "Finished work" underneath, so the list a student reads is a to-do.
  const doneList = $('[data-sw-done-list]');
  const closed = !!(klass && klass.archived);
  const open = rows.filter((r) => OPEN(r.status.state));
  const finished = rows.filter((r) => !OPEN(r.status.state));
  list.innerHTML = '';
  if (doneList) doneList.innerHTML = '';
  for (const { a, status } of open) list.appendChild(row(a, status, now, closed));
  for (const { a, status } of finished) {
    (doneList || list).appendChild(row(a, status, now, closed));
  }

  const outstanding = rows.filter(
    (r) => r.status.state === 'overdue' || r.status.state === 'not-due').length;

  // Nothing due is good news and gets said as good news. An empty box would
  // read as something failing to load.
  // Cleared on every successful paint, so a recovered connection does not
  // leave a stale alert above real work.
  show($('[data-sw-error]'), false);

  /* An archived class is a finished term, not a broken one. The work stays
     listed because it is still the record of what was set -- deleting it from
     view would lose a student their own history -- but "nothing outstanding"
     would be the wrong reassurance and an overdue count would be a deadline
     that no longer exists. So it says which it is. */
  show($('[data-sw-closed]'), closed && rows.length > 0);

  show(none, rows.length === 0);
  show(empty, !closed && rows.length > 0 && outstanding === 0);
  show(list, open.length > 0 || !doneList);
  const done = $('[data-sw-done]');
  if (done && doneList) {
    const n = $('[data-sw-done-n]');
    if (n) n.textContent = String(finished.length);
    show(done, finished.length > 0);
    // For a closed class the list is the record, so it starts open.
    done.open = closed;
  }
  show(section, true);

  const note = $('[data-sw-how]');
  if (note) {
    const text = note.querySelector('[data-sw-how-text]') || note;
    text.textContent = HOW_LATE_IS_DECIDED;
    show(note, rows.length > 0);
  }

  announce({
    inClass: true,
    className: klass && klass.name ? klass.name : '',
    outstanding: closed ? 0 : outstanding,
    overdue: closed ? 0 : rows.filter((r) => r.status.state === 'overdue').length,
    closed,
  });
}

async function boot(user) {
  const section = $('[data-sw]');
  if (!section || !CORE) return;
  if (!user) {
    show(section, false);
    announce({ inClass: false });
    return;
  }
  let classId = currentClassId();
  if (!classId) classId = await loadMembership(user.uid).catch(() => null);
  if (!classId) {
    // Not in a class is not a failure and gets no empty state. A learner
    // working alone has nothing owed to anyone.
    show(section, false);
    announce({ inClass: false });
    return;
  }
  /* THE POINTER CAN OUTLIVE THE ENROLMENT.
   *
   * users/{uid}.classId is written by the student when they join and cleared
   * when they leave. A TEACHER removing a student deletes the roster seat and
   * cannot touch that student's account document -- the rules do not let them,
   * correctly -- so a removed student keeps a classId naming a class they are
   * no longer in.
   *
   * Measured: this panel went on listing that class's assignments as work they
   * owed. The reads all succeed, because a teacher's assignments stay
   * readable; what is gone is the ENROLMENT, and enrolment is the only thing
   * that makes any of it theirs.
   *
   * Treated exactly as "in no class", because that is what it is: the panel
   * disappears rather than showing an error, since being out of a class is not
   * a failure and a learner working alone has nothing owed to anyone. */
  const stillIn = await isEnrolled(classId, user.uid).catch(() => true);
  if (!stillIn) {
    show(section, false);
    announce({ inClass: false });
    return;
  }

  await loadManifest();
  try {
    await paint(user.uid, classId);
  } catch (e) {
    /* A READ FAILURE IS NOT AN EMPTY LIST, and hiding the section made those
       two indistinguishable.
     *
     * This panel is where a student finds out what has been set for them. When
     * the read failed it disappeared entirely, so the page said, in effect,
     * "your teacher has set you nothing" -- to a student who may well have
     * work due tomorrow. That is the worst possible reading of a network
     * error, and it was silent: no console message, no state, nothing to
     * distinguish it from a class with no assignments.
     *
     * The section now stays and says what happened, whose fault it is, and
     * that the deadline has not moved. */
    show(section, true);
    show($('[data-sw-list]'), false);
    show($('[data-sw-empty]'), false);
    show($('[data-sw-none]'), false);
    show($('[data-sw-how]'), false);
    show($('[data-sw-error]'), true);
    show($('[data-sw-done]'), false);
    announce({ inClass: true, error: true });
  }
}

document.addEventListener('pypath:auth', (e) => {
  boot(e.detail && e.detail.user).catch(() => {});
});
if (currentUser()) boot(currentUser()).catch(() => {});

export { boot };
