# PyPath

Static site (plain HTML/CSS/JS, no build step) on Vercel, with Firebase Auth and
Firestore behind it.

## Two deploy targets, one push

Pushing to `main` auto-deploys the *site* via Vercel. It does not deploy
`firestore.rules`. Rules go to Firebase through a separate command:

```bash
npx firebase deploy --only firestore:rules
```

**Any change to `firestore.rules` is not finished at the commit.** Say so in the
summary, and treat the deploy as part of the task rather than a follow-up — but
leave the command itself to the user. Pushing security rules to production is
their call, not something to run on their credentials.

This split is easy to miss because nothing catches it. `npm run test:rules` runs
the emulator against the working-tree rules file, so it passes while production
is still enforcing the old ones; CI runs those same tests and stays green; and
Vercel reports a clean deploy because its half succeeded. The site looks current
and a write fails with `permission-denied: Missing or insufficient permissions`.
See `DEPLOYMENT.md` → Troubleshooting.

When writing a plan under `docs/superpowers/plans/` that touches
`firestore.rules`, put the rules deploy in the verification task explicitly. The
plans that led to this gap ended at "Commit."

## The Firestore cache is multi-tab, and the warning about it is a bug

`firebase-config.js` configures `persistentLocalCache({ tabManager:
persistentMultipleTabManager() })`. The `tabManager` is not decoration. The
no-argument `persistentLocalCache()` resolves, inside the SDK, to
`persistentSingleTabManager()` — one tab holds an exclusive IndexedDB lock and
every other tab silently drops to a **memory-only, empty** cache. An empty
cache is the precondition behind "a real teacher is told they are a student";
`assets/js/profile.js` documents the mechanism at length.

So if you see this in a console:

```
failed-precondition: Failed to obtain exclusive access to the persistence layer
```

that is a **regression, not background noise**. It was ambient on essentially
every page for weeks before anyone read it as a cause. `scripts/verify-multi-tab-cache.py`
asserts it is absent with three tabs open, and is confirmed to fail when the
configuration is reverted.

The related rule, enforced by `tests/role-reader-discipline.test.js`: outside
`profile.js`, never read the `users/{uid}` document. Write it freely, read the
subcollections beneath it freely, but route reads of the account record itself
through `loadProfile()` — it shares one server-confirmed read per page and
refuses to answer from a view carrying our own unacknowledged writes.

## Rules and site are in sync (checked 2026-09-06)

The deployed Firestore ruleset is byte-identical to `firestore.rules`, and the
site on Vercel is current with `main`. Both were verified rather than assumed:
the ruleset was fetched back from the Firebase Rules API and diffed against the
working tree, and the deployed JS was fetched from mypypath.com.

That is worth re-checking, the same way, whenever `firestore.rules` changes,
because nothing catches the gap on its own — `npm run test:rules` passes against
the working tree, CI stays green, and Vercel reports a clean deploy because its
half succeeded. To check:

```bash
npx firebase deploy --only firestore:rules     # the rules half; main only does the site
```

A note that lived here previously said a quiz-feature rules deploy "may still be
pending". It was not — that ruleset went out on 2026-08-19. Removed rather than
left, because a stale warning about production state is worse than none: it
teaches the next person to discount the section.

## The teacher dashboard reads summaries, not events

`classroom-dashboard.js` reads one `summary/current` per student and expands it
back into a canonical event log, so every derivation still runs through the same
`classroom-core.js` functions. Measured on a seeded 30-student class:
**2,451 reads per open → 95**.

Two rules follow from that, and breaking either reintroduces the bug:

- **Never add a second implementation of a `classroom-core.js` derivation that
  reads a summary directly.** The expansion exists so there is one `unitState`,
  one `percentComplete`, one `assignmentStatus`. `tests/roster-summary.test.js`
  asserts the canonical log answers every one of them identically to a real one.
- **The fallback is missing-only, never staleness-based.** A summary that looks
  old is still the student's own account of themselves; re-reading 500 events
  because a timestamp looked stale reintroduces the whole cost on exactly the
  classes with the most data.

Two write-side rules in `roster-summary.js`, both learned from bugs that reached
teachers (`tests/roster-summary-write.test.js`):

- **Every event is stamped before it enters the summary.** The batch from
  `events.js` carries no `at`; only the log gets a server time. Unstamped, every
  summary date was 0, and a completion at 0 is before every due date, so late
  work showed as on time.
- **A student's first summary is built from their own event log, never from
  empty**, and a summary with content but no dates is rebuilt the same way.
  Starting from empty made a student's whole history vanish from the dashboard
  the next time they did anything.

The canonical log is *not* a substitute for the real one where individual events
matter — `groupByDay()`'s timeline is the clear case. The drill-down and both
exports keep reading events, and should.

Measure, do not estimate: `?readcount=1` switches on `assets/js/read-counter.js`,
and `scripts/measure-dashboard-reads.py` reports a whole dashboard open.

## Five browser checks that are not in `npm test`

Most of what accessibility, layout and performance ask about is a property of
RENDERED output, which a jsdom test cannot see. Each of these drives a real
browser and exits non-zero on a regression:

```bash
npm run test:a11y      # axe-core over 12 page shapes. Budget is ZERO.
npm run test:mobile    # 17 pages at 7 sizes (320–1920px), clipping and mobile menus.
npm run test:keyboard  # tab order, focus rings, keyboard traps.
npm run test:motion    # nothing may animate under prefers-reduced-motion.
npm run test:perf      # page weight and request count, critical vs deferred.
```

Run them after any CSS or template change. The a11y budget is zero rather than
"no worse than before" because the site is genuinely at zero — a ratcheting
budget is the shape that lets a number sit at 92 for a year.

Two more need an emulator and a seeded class:

```bash
npm run emulators                              # terminal 1
STUDENTS=30 node scripts/seed-classroom.mjs    # terminal 2
node scripts/measure-dashboard-reads.py        # what a dashboard open costs
node scripts/verify-student-paths.mjs          # the four student states
```

None of these is a CI job yet: the token this was built with lacked GitHub's
`workflow` scope, so `.github/workflows/ci.yml` could not be written. The a11y
job is ready to paste in `docs/ci-a11y-job.md`; the other four follow the same
shape.

## Measure before concluding

Almost every number in the audit that prompted this work was wrong in a way
that changed what needed doing, and the pattern is worth knowing:

- "43 script tags on a lesson page" — the file has 7. It makes **67 requests**,
  because ES modules fan out. Requests are what a browser pays.
- "17 undersized tap targets" — **one**, once WCAG's spacing and inline
  exceptions are applied. The one is real and was on every lesson page.
- "two files both named main.css" — there is no `main.css` in this repo.
- "~10 breakpoints" — 14 media queries; a naive grep says 30 because it counts
  element `max-width` properties too. See `docs/css-breakpoints.md`.
- "`/quiz.html` has no empty state" — it had five, all unreachable, because the
  module top-level-awaits Firebase and its `DOMContentLoaded` listener was
  registered after the event had fired.

The scripts above exist so the next question of this kind is answered with a
number rather than a grep.

## The lesson layout is a product decision

Near full width, with the unit's lesson list as a left column that hands its
space to the lesson when it is closed. Gutters ~51px at 1280, ~58px at 1440,
~68px at 1920. Paragraphs 16px, lesson title 28px, section headings 19.5px.

**Do not reintroduce a reading-width cap, a centred column, or larger body
type.** This has now been done three times on line-length grounds -- 1280px in
f238ee3, then 45rem, then 60rem with 19px body text -- and reverted each time.
The owner knows what measure is. On a wide window a capped column leaves a
narrow strip of text with hundreds of pixels of empty page down each side, and
that is worse for this product than a long line. This overrides the
line-length guidance in `.claude/skills/frontend-design`.

Two things that look like bugs and are not:

- **Closing the sidebar moves the lesson.** That reflow is the point of the
  control: a reader closes the list to get a wider lesson. A collapse that
  leaves the lesson where it is has nothing to offer.
- **Lines are long on a 1920 monitor.** See above.

The width is decided in one place: the canvas block at the end of
`assets/css/pypath-theme.css` (`html body.page-unit` + `!important`). That
sheet loads last, so a correct-looking rule in `style.css` or `pypath-fast.css`
is inert against it. Change that block; do not stack another override behind
it. `REVIEW/lesson-spacing-and-pacing.md` describes the whole layout.

## Card geometry is Ariakit's ak-frame, compiled and committed

Cards, tiles and the hero band on the student pages and the teacher dashboard
take their radius and padding from Ariakit's `ak-frame` utilities, so a box
nested close inside another gets a concentric radius instead of its own guess.
Tokens (`hero`, `panel`, `card`, `tile`, `field`) live in
`scripts/frame/frame.css`; `npm run build:frame` compiles it with Tailwind v4
into `assets/css/frame.css`, which is committed because Vercel runs no build.
`tests/frame-css.test.js` fails if the committed file is stale.

- **Add an `ak-frame` class, run `npm run build:frame`.** Otherwise the class
  does nothing in production and the test says so.
- **Do not also set `padding` or `border-radius` on a frame in another sheet.**
  `app.css` loads after `frame.css` and would win silently. Remove the old
  declaration instead.
- **`ak-frame` sets `margin` too** (to the frame margin, zero). A frame's
  spacing from its siblings has to come from the parent's `gap` or a rule that
  outranks `.ak-frame`; see the end of `classroom.css`.
- **Borders that draw a frame's edge use `ak-frame-border`**, so the radius
  maths counts them.
- The build strips what `@ariakit/tailwind` emits globally, notably
  `:root { color-scheme: light dark }`, which would override the site's theme.

## Two cascade traps this codebase has already sprung twice

`pypath-theme.css` and `home-path.css` load **after** `style.css`, so a
correct-looking rule in the shared sheet can be silently inert:

- the sticky-footer flex column was right and did nothing, because the theme
  set `min-height: 100%` on the same selector;
- a 12px font-size floor was right and did nothing for one component, because
  `home-path.css` set its own `0.72rem`.

Both were invisible on the page and obvious the moment anything was measured.
If a style change appears to have no effect, check what loads after it before
concluding the selector is wrong.

## The adaptive engine: two languages, one model

`engine/` (Python, scikit-learn, its own venv) trains a skill-mastery model
offline. `assets/js/recommend.js` scores the frozen export
(`assets/data/model/mastery-v1.json`) in the browser for the "Practice next"
panel. The JS is a line-for-line port of `engine/pypath_engine/model_core.py`
and `policy.py`, held to them by shared fixtures in `tests/fixtures/adaptive/`:
change one side alone and `tests/recommend-parity.test.js` or
`engine/tests/test_parity.py` fails, which is the point.

- Rebuild everything: `cd engine && .venv/bin/python -m pypath_engine all`.
  See `engine/README.md`.
- The skill taxonomy's source is `scripts/skills-source.mjs`. Never hand-edit
  `assets/data/skills.json`. `npm run validate:skills` runs inside `npm test`.
- Results so far are from **simulated** students. `engine/REPORT.md` and
  `engine/MODEL_CARD.md` say so, and anything quoting them must too.
- Nothing it produces is a grade or a ranking. The events are self-reported
  (see the note at the top of `events.js`).
- The retraining procedure lives in `.claude/skills/pypath-ml/`.

## End-of-unit tests: fair first, then hard

Pools live in `assets/data/unit-tests/` (Foundations, hand-written JSON) and
`assets/data/unit-tests/data/` (written by `node scripts/build-data-unit-tests.cjs`
from `scripts/data-unit-tests-pool.cjs` and the `-frq*.cjs` files). A paper
draws 10 MCQs and 1 free-response problem.

- **Run `python3 scripts/verify-unit-tests.py` after any change.** It runs
  every code question against its keyed answer and grades every problem's
  cases against the reference in `tests/fixtures/unit-test-reference.py`.
  Every correct-answer check here was a real bug: three Unit 1 problems had
  `kind: "generated"` cases the grader cannot run, and a Data answer key said
  a merge on int vs text keys "matches nothing" when the lesson teaches that
  it raises.
- **Never change a question in place.** Papers and quizzes store question ids
  and the review screen reads the live pool. Mark the old one
  `"retired": true` (kept for lookups, never drawn or offered) and add the
  new one under a new id.
- **Test only what the unit's lessons teach.** `def` and `return` arrive in
  Unit 3, so Units 1–2 starters write the function and `return result`;
  `result = None` makes a blank answer score zero.
- `tests/unit-test-content.test.js` holds the structure: no answer slot over
  40% of a pool, at most 5% of answers given away by being the longest
  choice, at least 20 live MCQs and 3 problems per unit.

## The Python for Data pages are generated

`data.html`, `courses.html` and everything under `data/` are written by
`npm run build:data-course`. A fix made only in the HTML is undone by the next
rebuild; SEO-002's unit descriptions sat that way for six weeks. Change
`scripts/build-data-course.cjs` (or its content modules) and rebuild.
`npm run check:data-course` rebuilds and fails if anything committed differs,
so on a clean tree it should print nothing. The unit card icons for both
courses come from `scripts/unit-icons.cjs`.

## The home hero is the name over the range

Full bleed: "PyPath" large and centred in the sky, one line ("Two courses.
One winding trail through Python.") and two buttons, over a see-through
mountain range (`.home-hero__range`: snow-capped peaks framing the name,
pines, a sun, drifting clouds, birds, a dotted trail up to a flag) and a
ridge line across the bottom of the window. The nearest ridge is filled with
`--home-paper`, the next section's own colour, and a dotted trail
(`.home-tour__trail`) starts on those hills and winds down to the "See PyPath"
heading, so the hero has no bottom edge; keep the two the same colour. The
text-only version was "too
bland"; the owner asked for transparent mountains and more visuals. Every
layer is a flat fill at low opacity (no gradients). On phones the sun, birds
and trail are hidden because they land on the buttons. The floating island
is gone at the owner's request, so there are no stop links and no
`summit-3d.js` on the home page; the trail below is the map. `summit-art.svg` is still
used on the sign-in pages.

The owner tried and turned down, in order: words beside the mountain, words
above it, giant "Learn / Python." type with the art faded behind (b2563c4,
reverted), a live code editor, a bento grid of product tiles, two course
panels, three plain text-only heroes ("too bland"), and the floating island
itself. Do not redesign the hero unless asked. `tests/home-hero.test.js`
holds the structure; `node tests/browser/hero.mjs` measures fit.

## The sandbox is one IDE card that follows the site theme

`sandbox.html`: projects and "Start from an example" on the left, then a card
with the toolbar across the top and the editor and console side by side (the
console drops under the code at 980px and below). **The editor is light in
light mode and dark in dark mode** -- the owner asked for that after a
dark-in-both-themes version. Its palette is the `--sb-*` variables at the top
of `assets/css/sandbox.css`, one set per theme; change a colour there, not in
a rule. That styling is scoped to `.page-sandbox .cm-s-pypath`, so lesson
editors keep the shared pypath theme.

The card can be resized and made full screen (`setupLayoutControls()` in
`assets/js/sandbox.js`): a handle between code and output, a handle along the
bottom, both keyboard-operable separators whose sizes are kept in
`localStorage` (`pypath-sandbox-layout`, device-only), and a full-screen
button. Full screen has to lift `main` above the header (main sits at
z-index 1) and clear the reveal's `will-change: transform` on the workspace,
which otherwise becomes the box the fixed card fills.

`sandbox.css` is loaded by `sandbox.html` only (it was in `pypath-fast.css`
and pushed the classroom page over the perf budget's CSS limit); the page
padding is in `pypath-theme.css`. Examples live in `EXAMPLES` in
`assets/js/sandbox.js` and must not call `input()`, which has nothing to read
from in the browser.

## The student page (/progress.html, "My class") reads top to bottom

Who you are and your class; the one next thing (a big "Continue" card naming
the next lesson); three numbers (class work due, Foundations units done,
lessons passed); jump links; then Class work and Your courses, with Practice
next in a side column on a wide window. The owner called the old version
"hard to understand, confusing, bland".

- **Three scripts fill it.** `progress-page.js` does the greeting (from the
  account's display name; a leading title like "Ms" keeps the whole name),
  the continue card, the unit tiles and both courses. `student-work.js` does
  Class work and tells the top of the page what it found through a
  `pypath:class-work` event (`inClass`, `className`, `outstanding`,
  `overdue`, `closed`, `error`). `practice-next.js` shows one card per
  lesson: the engine can rank an exercise and a quiz question from the same
  lesson separately, and the page used to print that title three times.
- **Checked at 11 widths, 320 to 1920.** Unit names wrap rather than truncate,
  the phone shows the three numbers as a list, and the phone breakpoint is
  640px (the scale in `tests/css-breakpoints.test.js`).
- **Class work lists what is owed;** finished work folds into "Finished work"
  (`[data-sw-done]`), open by default only for a closed class, which also
  gets no Start buttons. Each card's one button goes to the first part not
  yet done.
- **Styles are all in `assets/css/progress.css`,** which only this page loads.
  `app.css` keeps just the shared student-page rules (main padding, h1, pill
  buttons). The band is the page's one ink surface.
- **Do not wrap the course block in `<article>`.** `gate.js` badges any
  article holding a unit link as a locked card ("Account required").
- To see it as a real student: `npm run emulators`, `npm run seed`, sign in as
  `student04@pypath.test` / `pypath123`. `node scripts/verify-student-paths.mjs`
  walks the four class states; add `FIREBASE_FROM_NODE_MODULES=1` where
  gstatic.com is blocked.

## Motion: small, and only where something changed because you did it

- A choice slides: `core.js` puts one `.glide-pill` behind the chosen option
  of `.segmented` (settings), `.cr-segments` (roster filters) and the desktop
  `.nav-pill` (follows the pointer, settles back on the current page). Add a
  group to `GROUPS` there rather than writing another indicator.
- The styles are the "MOTION" block at the end of `pypath-theme.css`: toggle
  glide, account menu and language dialog settle-in, `details` content, and
  reveals that ease their transform as well as their opacity.
- Layout transitions (the lesson list closing) are gated on
  `html.motion-ready`, which `core.js` sets after load, so a page never opens
  mid-animation.
- Reduced motion is handled once, by the backstop at the end of `style.css`.
  Do not add per-rule exceptions; `npm run test:motion` checks it.
- Radios and checkboxes behind custom controls are visually hidden, never
  `display: none`, which takes them out of the tab order and off the arrow
  keys. The settings ones were, until this.

## Checks

- `npm test` — unit tests (vitest)
- `npm run test:rules` — Firestore rules against the local emulator (needs Java)
- `npm run validate:skills` — the skill taxonomy (also inside `npm test`)
- `npm run serve` — static server on :8080 for browser verification

## Looking at a populated teacher dashboard

The dashboard cannot be judged empty — every panel on it summarises a class that
has done some work. To see it with a realistic class, in three terminals:

```bash
npm run emulators     # auth :9099, firestore :8081
npm run seed          # 14 students, ~1000 events, 3 assignments
npm run serve         # then sign in at /login.html
```

Sign in as `teacher@pypath.test` / `pypath123`. `firebase-config.js` points the
site at the emulators automatically on localhost, so this is the real dashboard
over invented data — nothing touches the live project. Re-running the seed is
safe; clear it with the emulator's own wipe endpoint if you want a fresh start.

## Layout

- `assets/js/` — app scripts, injected into pages by `scripts/bake_layout.py`
- `firestore.rules` — all access control; `firebase-config.js` is public by design
- `docs/superpowers/specs/` and `docs/superpowers/plans/` — design docs and plans
- `.claude/skills/` — `webapp-testing` for browser checks, `frontend-design` for UI
