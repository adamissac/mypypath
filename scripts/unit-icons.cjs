/* The topic icon on each unit card, for both courses.
 *
 * One source for curriculum.html (hand-written) and data.html (written by
 * scripts/build-data-course.cjs). tests/unit-cards.test.js checks both pages
 * carry exactly these, so an icon cannot drift between the page and this file.
 *
 * 24x24, 2px round strokes, currentColor: the card's CSS sets the colour from
 * the course's own tokens, so the same markup is sky blue in Foundations and
 * violet in Python for Data. Inline rather than a sprite or image: no request,
 * nothing to wait for, and nothing to shift when it arrives.
 */
'use strict';

const FOUNDATIONS = {
  1: '<path d="m5 8 4 4-4 4"/><path d="M12 17h7"/>', // Foundations: a prompt
  2: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10"/><path d="M18 9a7 7 0 0 1-7 7H6"/>', // Control flow: a branch
  3: '<path d="M9 4C6 7 6 17 9 20"/><path d="M15 4c3 3 3 13 0 16"/><path d="M11 12h2"/>', // Functions: a call
  4: '<path d="M8 4H5v16h3"/><path d="M16 4h3v16h-3"/><path d="M9.5 12h.01M12 12h.01M14.5 12h.01"/>', // Data structures: a list
  5: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5Z"/><path d="m3 7.5 9 4.5 9-4.5"/><path d="M12 12v9"/>', // Modules: a package
  6: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/><path d="M7 11v3a3 3 0 0 0 3 3h3"/>', // OOP: a class and an instance
  7: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M12 11v4"/><path d="M12 18h.01"/>', // Files and errors
  8: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>', // Testing: a pass
  9: '<path d="M13 3 5 14h6l-1 7 8-11h-6Z"/>', // Advanced topics
  10: '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4.5L17 13H5"/>', // Capstone: the summit flag
};

const DATA = {
  1: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18"/><path d="M9 10v10"/>', // Data in plain Python: a table
  2: '<path d="m15 4 5 5-9 9H6v-5Z"/><path d="m12 7 5 5"/><path d="M4 21h16"/>', // Cleaning: an eraser
  3: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>', // Arrays: a grid
  4: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18"/><path d="M9 4v16"/><path d="M15 4v16"/>', // DataFrames: columns
  5: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>', // Getting data in
  6: '<path d="M3 5h18l-7 8v6l-4 2v-8Z"/>', // Filtering: a funnel
  7: '<path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/>', // Grouping: stacked layers
  8: '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/>', // Combining tables: a join
  9: '<path d="m3 17 5-5 4 3 8-8"/><path d="M15 7h5v5"/>', // Time series: a trend
  10: '<path d="M5 20v-9"/><path d="M12 20V5"/><path d="M19 20v-6"/><path d="M3 20h18"/>', // Visualising: a bar chart
};

const ICONS = { foundations: FOUNDATIONS, data: DATA };

/* The element the card's CSS expects. Decorative: the unit's number and title
 * are already text on the card. */
function unitIcon(course, n) {
  const paths = ICONS[course][n];
  if (!paths) throw new Error(`no unit icon for ${course} unit ${n}`);
  return '<span class="unit-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" '
    + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">'
    + paths + '</svg></span>';
}

/* Replaces the old rotated number ribbon. Still a <div>, so the translation
 * snapshots, which address the card's children by tag position, keep matching. */
function unitTop(course, n) {
  return `<div class="unit-card__top">${unitIcon(course, n)}<span class="unit-num">Unit ${n}</span></div>`;
}

module.exports = { ICONS, unitIcon, unitTop };
