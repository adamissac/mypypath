import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

/* The everyday student pages: one shared refinement sheet, and the quiz page's
 * question styles, which it had never loaded. */

const read = (p) => fs.readFileSync(p, 'utf8');
const PAGES = ['login.html', 'signup.html', 'progress.html', 'account.html',
  'quiz.html', 'unit-test.html', 'settings.html'];

describe('a set quiz is styled like a lesson quiz', () => {
  it('loads checks.css, where the question kinds are styled', () => {
    // Matching, ordering and fill-the-blank were rendering with bare browser
    // controls: grey native buttons and 20px tap targets.
    expect(read('quiz.html')).toMatch(/<link rel="stylesheet" href="\/assets\/css\/checks\.css\?v=[0-9a-f]{10}" \/>/);
  });

  it('is exempt from the baker stripping checks.css off non-lesson pages', () => {
    const baker = read('scripts/bake_layout.py');
    expect(baker).toMatch(/NEEDS_QUESTION_STYLES = \{'quiz\.html'\}/);
    expect(baker).toMatch(/if path\.name not in NEEDS_QUESTION_STYLES:\s*\n\s*tags\.append\(CHECKS_CSS\)/);
  });

  it('still keeps checks.css off a landing page', () => {
    expect(read('index.html')).not.toMatch(/checks\.css/);
    expect(read('courses.html')).not.toMatch(/checks\.css/);
  });
});

describe('the shared refinement sheet', () => {
  const css = read('assets/css/app.css');

  it('is the last stylesheet on every page it serves, so it refines rather than competes', () => {
    for (const page of PAGES) {
      const html = read(page);
      const links = [...html.matchAll(/<link rel="stylesheet" href="\/assets\/css\/([a-z-]+)\.css/g)].map((m) => m[1]);
      expect(links[links.length - 1], page).toBe('app');
    }
  });

  it('reaches only the pages it is meant for', () => {
    // Every rule is scoped to one of these body classes (or is the shared
    // brand panel, or a custom property on :root), so nothing here can touch
    // a lesson, the home page or the teacher dashboard.
    const body = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...body.matchAll(/([^{}@]+)\{/g)]
      .map((m) => m[1].trim())
      .filter((s) => s && !s.startsWith('to') && !s.startsWith('media') && !/^\d/.test(s));
    const allowed = /^(:root|\.page-(auth|login|signup|progress|account|quiz|unit-test|settings)\b|\.auth-aside)/;
    for (const group of selectors) {
      for (const sel of group.split(',').map((s) => s.trim()).filter(Boolean)) {
        expect(sel, sel).toMatch(allowed);
      }
    }
  });

  it('adds no !important and no z-index', () => {
    const body = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(body).not.toMatch(/!important/);
    expect(body).not.toMatch(/z-index/);
  });

  it('turns off its transitions for a reduced-motion visitor', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });
});

describe('the sign-in panel is decoration only', () => {
  for (const page of ['login.html', 'signup.html']) {
    it(`${page}: hidden from assistive tech, with an empty alt`, () => {
      const html = read(page);
      expect(html).toMatch(/<aside class="auth-aside[^"]*" aria-hidden="true">/);
      expect(html).toMatch(/<img class="auth-aside__art" src="\/assets\/img\/summit-art\.svg(\?v=[0-9a-f]+)?" alt=""/);
    });
  }
});
