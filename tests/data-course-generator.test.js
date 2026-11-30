import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';

/* The Python for Data pages are written by scripts/build-data-course.sh, and a
 * fix made only in the generated HTML is undone by the next rebuild. Two had
 * been: SEO-002's unit descriptions, and where courses.html loads its sheet.
 * Requiring the generator runs it, so this checks the committed pages against
 * the same inputs and the generator source against the rule, without writing.
 * For the whole picture, rebuild on a clean tree: `npm run build:data-course`
 * then `git status` should show nothing. */

const require = createRequire(import.meta.url);
const C = require('../scripts/data-course-content.cjs');
const read = (p) => fs.readFileSync(p, 'utf8');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

describe('Python for Data unit overview descriptions', () => {
  for (let n = 1; n <= 10; n++) {
    it(`data/unit-${n}.html carries its number, title and blurb`, () => {
      const unit = C[`unit${n}`];
      const want = `Python for Data Unit ${n}: ${unit.title}. ${unit.blurb}`;
      const html = read(`data/unit-${n}.html`);
      expect(html).toContain(`<meta name="description" content="${esc(want)}" />`);
      expect(html).toContain(`<meta property="og:description" content="${esc(want)}" />`);
    });
  }

  it('comes from the generator, not from hand edits to the pages', () => {
    const gen = read('scripts/build-data-course.cjs');
    expect(gen).toMatch(/function unitDescription\(unit\)/);
    expect(gen).toContain('return `Python for Data Unit ${unit.n}: ${unit.title}.${blurb}`;');
    expect(gen).toMatch(/unitDescription\(unit\), unitPage\(unit\)/);
  });
});

describe('courses.html', () => {
  it('loads courses.css ahead of the locale bootstrap, as the generator writes it', () => {
    const html = read('courses.html');
    const css = html.indexOf('/assets/css/courses.css');
    const boot = html.indexOf('<script data-i18n-bootstrap>');
    expect(css).toBeGreaterThan(0);
    expect(css).toBeLessThan(boot);
    expect(read('scripts/build-data-course.cjs')).toMatch(/<script data-i18n-bootstrap>\|<\\\/head>/);
  });
});
