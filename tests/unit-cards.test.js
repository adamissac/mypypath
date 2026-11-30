import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';

/* The unit cards on both course pages: a topic icon and "Unit N" on top, from
 * one shared source, instead of the rotated number ribbon. */

const require = createRequire(import.meta.url);
const { ICONS, unitTop } = require('../scripts/unit-icons.cjs');
const read = (p) => fs.readFileSync(p, 'utf8');

const PAGES = [['curriculum.html', 'foundations'], ['data.html', 'data']];

describe('unit cards', () => {
  for (const [page, course] of PAGES) {
    it(`${page}: every card carries its icon from scripts/unit-icons.cjs`, () => {
      const html = read(page);
      expect(html).not.toMatch(/unit-ribbon/);
      for (let n = 1; n <= 10; n++) expect(html, `unit ${n}`).toContain(unitTop(course, n));
      expect(html.match(/class="unit-card__top"/g)).toHaveLength(10);
    });

    it(`${page}: icons are decorative, the number is text`, () => {
      const html = read(page);
      expect(html.match(/<span class="unit-icon" aria-hidden="true">/g)).toHaveLength(10);
      expect(html).toMatch(/<span class="unit-num">Unit 10<\/span>/);
    });

    it(`${page}: shows teachers the same "Teacher view" note`, () => {
      expect(read(page)).toMatch(/class="teacher-view-note" role="note" data-teacher-only hidden/);
    });
  }

  it('has an icon for all ten units of both courses', () => {
    for (const course of ['foundations', 'data']) {
      expect(Object.keys(ICONS[course]).map(Number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    }
  });

  it('the data course generator writes the same markup, so a rebuild keeps it', () => {
    const gen = read('scripts/build-data-course.cjs');
    expect(gen).toMatch(/require\('\.\/unit-icons\.cjs'\)/);
    expect(gen).toContain("${unitTop('data', u.n)}");
    expect(gen).toMatch(/<aside class="teacher-view-note" role="note" data-teacher-only hidden>/);
  });

  it('keeps the card styles free of the old ribbon', () => {
    expect(read('assets/css/pypath-theme.css')).not.toMatch(/\.unit-ribbon/);
  });
});
