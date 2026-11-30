import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { build } from '../scripts/build-frame-css.mjs';

/* assets/css/frame.css is compiled from scripts/frame/frame.css (Tailwind v4 +
 * Ariakit's ak-frame) and committed, because the site has no deploy build. */

const read = (p) => fs.readFileSync(p, 'utf8');
const css = read('assets/css/frame.css');

describe('the compiled ak-frame sheet', () => {
  it('is current with its source and the classes the pages use', () => {
    // Fails after adding an ak-frame class to a page or script without
    // running `npm run build:frame`: the class would do nothing in production.
    expect(build()).toBe(css);
  });

  it('carries none of the global rules @ariakit/tailwind would otherwise emit', () => {
    // color-scheme on :root would turn native controls dark whenever the OS is
    // dark, whatever theme the visitor chose; the layer colour system is unused.
    expect(css).not.toMatch(/color-scheme/);
    expect(css).not.toMatch(/:where\(:disabled/);
    expect(css).not.toMatch(/\.ak-layer/);
  });

  it('adds no preflight and no other Tailwind utilities', () => {
    const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/^\s*([.:*][^{]*)\{/gm)].map((m) => m[1].trim());
    for (const s of selectors) expect(s, s).toMatch(/^(\.(max-[^ ]*\\:)?-?ak-frame|:root, :host|\*, ::before, ::after, ::backdrop)/);
  });
});

describe('pages that use ak-frame load it', () => {
  const PAGES = ['login.html', 'signup.html', 'progress.html', 'account.html', 'quiz.html', 'unit-test.html', 'settings.html', 'classroom.html'];
  for (const page of PAGES) {
    it(page, () => {
      const html = read(page);
      expect(html).toMatch(/<link rel="stylesheet" href="\/assets\/css\/frame\.css\?v=[0-9a-f]{10}" \/>/);
    });
  }

  it('the student pages load it just before app.css, which stays last', () => {
    for (const page of PAGES.filter((p) => p !== 'classroom.html')) {
      const links = [...read(page).matchAll(/<link rel="stylesheet" href="\/assets\/css\/([a-z-]+)\.css/g)].map((m) => m[1]);
      expect(links.slice(-2), page).toEqual(['frame', 'app']);
    }
  });
});
