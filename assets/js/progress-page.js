/* PyPath — progress dashboard. Renders from ProgressStore, which works for
   guests and signed-in users alike. */
(function () {
  'use strict';

  var TOTAL_UNITS = 10;

  /* Unit and lesson titles, for the unit tiles and the "continue" card. The
     same manifest student-work.js reads; fetched once. Until it arrives the
     tiles say "Unit 3" and the card names the unit only. */
  var manifest = null;
  function loadManifest() {
    if (manifest || typeof fetch !== 'function') return;
    manifest = { lessons: [] };
    fetch('/assets/data/curriculum.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (m) {
        if (m && m.lessons) { manifest = m; render(); }
      })
      .catch(function () { /* titles are a nicety; the numbers stand alone */ });
  }
  function unitTitle(n) {
    var lessons = (manifest && manifest.lessons) || [];
    for (var i = 0; i < lessons.length; i++) {
      if (lessons[i].unit === n && lessons[i].unitTitle) return lessons[i].unitTitle;
    }
    return '';
  }
  function lessonTitle(path) {
    var lessons = (manifest && manifest.lessons) || [];
    for (var i = 0; i < lessons.length; i++) {
      if (lessons[i].path === path) return lessons[i].title;
    }
    return '';
  }

  function setText(sel, text) {
    var node = document.querySelector(sel);
    if (node) node.textContent = text;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  function tickIcon() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M5 12.5l4.2 4.2L19 7');
    svg.appendChild(path);
    return svg;
  }

  function passedList() {
    var LP = window.PyPathLessonProgress;
    if (!LP || !LP.passedLessons || !window.ProgressStore) return [];
    try {
      return LP.passedLessons(JSON.parse(window.ProgressStore.getItem('pypath-progress-lessons') || '{}'));
    } catch (e) {
      return [];
    }
  }

  /* The "continue" card: the first lesson not yet passed in the first unit
     not yet finished, named, so the biggest thing on the page is the next
     thing to do. */
  function paintNext(firstIncomplete, lessonsPassedTotal) {
    var card = document.getElementById('progress-resume');
    if (!card) return;
    var LP = window.PyPathLessonProgress;
    var C = window.PyPathCurriculum;
    var unit = firstIncomplete === null ? TOTAL_UNITS : firstIncomplete;
    var paths = C && C.lessonsIn ? C.lessonsIn(unit) : [];
    var next = LP && LP.nextUnfinished ? LP.nextUnfinished(paths, passedList()) : null;
    var title = unitTitle(unit);

    card.href = firstIncomplete === null
      ? '/units/unit-' + TOTAL_UNITS + '.html'
      : (next || '/units/unit-' + unit + '.html');
    setText('[data-me-next-label]', firstIncomplete === null ? 'All ten units done'
      : lessonsPassedTotal ? 'Continue where you left off' : 'Start here');
    setText('[data-me-next-unit]', 'Unit ' + unit + (title ? ' · ' + title : ''));
    var lessonName = next ? lessonTitle(next) : '';
    setText('[data-me-next-lesson]', firstIncomplete === null ? 'Review any unit, or get your certificate'
      : lessonName || (next ? 'Next lesson' : 'Take the unit test'));
    card.setAttribute('aria-label', (firstIncomplete === null ? 'Review Unit ' : 'Resume Unit ') + unit
      + (lessonName ? ': ' + lessonName : ''));
  }

  function render() {
    if (!window.ProgressStore) return;
    loadManifest();
    var completed = window.ProgressStore.getCompletedUnits();
    var percent = Math.round((completed.length / TOTAL_UNITS) * 100);

    var count = document.getElementById('progress-count');
    if (count) count.textContent = String(completed.length);
    setText('[data-me-units]', String(completed.length));

    var meter = document.querySelector('.progress-page .progress-global');
    var bar = meter && meter.querySelector('.bar');
    if (bar && meter) {
      bar.style.width = percent + '%';
      meter.setAttribute('aria-valuenow', String(percent));
    }

    var list = document.getElementById('progress-units');
    if (!list) return;
    list.innerHTML = '';

    /* Per-unit detail, not a done/not-started flag. A learner eight lessons
       into a ten-lesson unit was previously told "Not started", which is both
       wrong and the most discouraging thing the page could have said to
       exactly the person who had done the most work without finishing. */
    var LP = window.PyPathLessonProgress;
    var breakdowns = LP && LP.allUnitBreakdowns ? LP.allUnitBreakdowns() : null;

    var firstIncomplete = null;
    var lessonsPassedTotal = 0;
    for (var n = 1; n <= TOTAL_UNITS; n++) {
      var unitInfo = breakdowns ? breakdowns[n - 1] : null;
      var done = completed.indexOf(n) !== -1 || (unitInfo && unitInfo.complete);
      if (unitInfo) lessonsPassedTotal += unitInfo.lessonsPassed || 0;
      var current = !done && firstIncomplete === null;
      if (current) firstIncomplete = n;

      var li = document.createElement('li');
      li.className = 'progress-unit ak-frame ak-frame-tile/tile' + (done ? ' completed' : '')
        + (current ? ' is-current' : '')
        + (!done && unitInfo && unitInfo.percent > 0 ? ' is-started' : '');

      // The stop on the trail: a tick once finished, the number otherwise.
      var badge = document.createElement('span');
      badge.className = 'progress-unit__badge';
      badge.setAttribute('aria-hidden', 'true');
      if (done) badge.appendChild(tickIcon());
      else badge.textContent = String(n);
      li.appendChild(badge);

      var link = document.createElement('a');
      link.className = 'route progress-unit__link';
      link.href = '/units/unit-' + n + '.html';
      var name = unitTitle(n);
      link.appendChild(document.createTextNode('Unit ' + n));
      if (name) {
        var nameEl = document.createElement('span');
        nameEl.className = 'progress-unit__name';
        nameEl.textContent = name;
        link.appendChild(nameEl);
      }
      li.appendChild(link);

      if (current) {
        var here = document.createElement('span');
        here.className = 'progress-unit__here';
        here.textContent = "You're here";
        li.appendChild(here);
      }

      var status = document.createElement('span');
      status.className = 'progress-unit__status';

      if (!unitInfo) {
        // lesson-progress.js missing; fall back to what the page said before.
        status.textContent = done ? 'Complete' : 'Not started';
        li.appendChild(status);
        list.appendChild(li);
        continue;
      }

      var percent = done ? 100 : unitInfo.percent;
      status.textContent = percent + '%';
      li.appendChild(status);

      // A real progressbar, so the figure is announced rather than left as a
      // decorative div a screen reader skips.
      var meter = document.createElement('div');
      meter.className = 'progress-unit__meter';
      meter.setAttribute('role', 'progressbar');
      meter.setAttribute('aria-label', 'Unit ' + n + ' progress');
      meter.setAttribute('aria-valuemin', '0');
      meter.setAttribute('aria-valuemax', '100');
      meter.setAttribute('aria-valuenow', String(percent));
      meter.setAttribute('aria-valuetext', percent + '% — ' + unitInfo.summary);
      var fill = document.createElement('div');
      fill.className = 'bar';
      fill.style.width = percent + '%';
      meter.appendChild(fill);
      li.appendChild(meter);

      var detail = document.createElement('span');
      detail.className = 'progress-unit__detail';
      detail.textContent = done ? 'Complete' : unitInfo.summary;
      li.appendChild(detail);

      list.appendChild(li);
    }

    setText('[data-me-lessons]', String(lessonsPassedTotal));

    var cert = document.getElementById('progress-certificate');
    if (cert) cert.hidden = completed.length !== TOTAL_UNITS;

    paintNext(firstIncomplete, lessonsPassedTotal);
  }

  /* ---- the top of the page: greeting, class, what is due ---- */

  /* "Hi, Jonas" from "Jonas Berg". A name that starts with a title is used
     whole ("Hi, Ms Iyer", not "Hi, Ms"), and no name means no greeting. */
  var TITLES = /^(mr|mrs|ms|miss|mx|dr|prof|sir|madam)\.?$/i;
  function firstName(user) {
    var full = String((user && user.displayName) || '').trim();
    if (!full) return '';
    var first = full.split(/\s+/)[0];
    return TITLES.test(first) ? full : first;
  }

  var classWork = null;
  function paintLead() {
    var lead = document.querySelector('[data-me-lead]');
    if (!lead) return;
    if (classWork && classWork.inClass && !classWork.error && !classWork.closed) {
      var n = classWork.outstanding || 0;
      var late = classWork.overdue || 0;
      lead.textContent = n === 0
        ? 'You are all caught up on class work. Here is where you are in the course.'
        : 'You have ' + n + (n === 1 ? ' piece' : ' pieces') + ' of class work to do'
          + (late ? ', ' + late + ' overdue' : '') + '. Start with the list below.';
      return;
    }
    lead.textContent = 'Where you are in the course, and what to do next.';
  }

  document.addEventListener('pypath:class-work', function (e) {
    classWork = (e && e.detail) || null;
    var inClass = !!(classWork && classWork.inClass);
    var chip = document.querySelector('[data-me-class]');
    if (chip) {
      chip.hidden = !(inClass && classWork.className);
      setText('[data-me-class-name]', inClass ? classWork.className || '' : '');
    }
    var stat = document.querySelector('[data-me-due-stat]');
    var showDue = inClass && !classWork.error;
    if (stat) {
      stat.hidden = !showDue;
      stat.classList.toggle('is-overdue', !!(showDue && classWork.overdue));
    }
    if (showDue) {
      var due = classWork.outstanding || 0;
      setText('[data-me-due]', String(due));
      var jumpN = document.querySelector('[data-me-jump-due]');
      if (jumpN) { jumpN.textContent = String(due); jumpN.hidden = due === 0; }
    }
    paintLead();
  });

  /* Jump links follow their sections: hidden while the section is. */
  function syncJump() {
    var pairs = [['work', '[data-sw]'], ['practice', '[data-practice-next]']];
    pairs.forEach(function (pair) {
      var link = document.querySelector('[data-me-jump="' + pair[0] + '"]');
      var section = document.querySelector(pair[1]);
      if (link && section) link.hidden = section.hidden;
    });
  }
  function watchSections() {
    syncJump();
    if (!window.MutationObserver) return;
    var mo = new MutationObserver(syncJump);
    ['[data-sw]', '[data-practice-next]'].forEach(function (sel) {
      var node = document.querySelector(sel);
      if (node) mo.observe(node, { attributes: true, attributeFilter: ['hidden'] });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchSections);
  else watchSections();

  /* The second course.
   *
   * Foundations progress is a list of completed unit numbers, because a unit
   * is finished by passing its test. Python for Data has no tests yet, so
   * there is nothing to complete a unit with -- what exists is lesson
   * progress, which is keyed by lesson path and therefore already recorded
   * for both courses.
   *
   * So this reports what is true rather than borrowing a shape that is not:
   * lessons done per unit, and nothing about units being "complete". A
   * student who has been working through Data used to see no trace of it
   * here at all.
   */
  function renderDataCourse() {
    var host = document.getElementById('progress-data-course');
    if (!host || typeof fetch !== 'function') return;

    fetch('/assets/data/curriculum-data.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (manifest) {
        if (!manifest || !manifest.lessons || !manifest.lessons.length) return;

        var done = {};
        try {
          var raw = window.ProgressStore.getItem('pypath-progress-lessons');
          var parsed = raw ? JSON.parse(raw) : {};
          if (parsed && typeof parsed === 'object') done = parsed;
        } catch (e) {
          done = {};
        }

        var byUnit = {};
        manifest.lessons.forEach(function (lesson) {
          var row = byUnit[lesson.unit] || (byUnit[lesson.unit] = { total: 0, done: 0,
            title: lesson.unitTitle });
          row.total += 1;
          if (done[lesson.path]) row.done += 1;
        });

        var units = Object.keys(byUnit).map(Number).sort(function (a, b) { return a - b; });
        if (!units.length) return;

        var list = document.createElement('ol');
        list.className = 'progress-units';
        var totalDone = 0;
        var totalLessons = 0;

        units.forEach(function (n) {
          var row = byUnit[n];
          totalDone += row.done;
          totalLessons += row.total;
          var all = row.total > 0 && row.done === row.total;
          var item = document.createElement('li');
          item.className = 'progress-unit ak-frame ak-frame-tile/tile' + (all ? ' completed' : '')
            + (!all && row.done > 0 ? ' is-started' : '');
          var badge = document.createElement('span');
          badge.className = 'progress-unit__badge';
          badge.setAttribute('aria-hidden', 'true');
          if (all) badge.appendChild(tickIcon());
          else badge.textContent = String(n);
          item.appendChild(badge);
          var link = document.createElement('a');
          link.className = 'route progress-unit__link';
          link.href = '/data/unit-' + n + '.html';
          link.appendChild(document.createTextNode('Unit ' + n));
          var nameEl = document.createElement('span');
          nameEl.className = 'progress-unit__name';
          nameEl.textContent = row.title;
          link.appendChild(nameEl);
          var meta = document.createElement('span');
          meta.className = 'progress-unit__detail';
          meta.textContent = row.done + ' of ' + row.total + ' lessons done';
          item.appendChild(link);
          item.appendChild(meta);
          list.appendChild(item);
        });

        var head = document.createElement('div');
        head.className = 'me-course__head';
        var heading = document.createElement('h3');
        heading.className = 'me-course__title';
        heading.textContent = 'Python for Data';
        var lead = document.createElement('p');
        lead.className = 'progress-headline';
        lead.textContent = totalDone + ' of ' + totalLessons + ' lessons done';
        head.appendChild(heading);
        head.appendChild(lead);

        host.innerHTML = '';
        host.appendChild(head);
        host.appendChild(list);
        host.hidden = false;
      })
      .catch(function () {
        // No second course on this deploy is a normal state, not an error.
      });
  }

  /* Both renders run once the page is parsed. This used to sit inside the
     `readyState === 'loading'` branch, which a deferred script never takes,
     so the second course was defined and never drawn. */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderDataCourse);
    document.addEventListener('DOMContentLoaded', render);
  } else {
    renderDataCourse();
    render();
  }

  document.addEventListener('pypath:auth', function (e) {
    var user = e.detail && e.detail.user;
    var guest = document.getElementById('progress-guest');
    if (guest) guest.hidden = !!user;
    var name = firstName(user);
    setText('[data-me-greeting]', name ? 'Hi, ' + name : 'My progress');
    paintLead();
  });

  // Re-render when the store actually changes. Do NOT guess with a timer: the
  // sign-in merge awaits two network round trips before it writes, so any fixed
  // delay loses the race and this page — whose whole purpose is showing
  // post-merge progress — would render pre-merge state.
  document.addEventListener('pypath:progress', render);
})();
