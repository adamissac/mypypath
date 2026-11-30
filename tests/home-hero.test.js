import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

/* The home hero is giant type with the course art behind it. The owner has
 * turned down "words beside a picture", "words above a picture" and a
 * full-bleed scene; these pin the shape that was chosen. Layout, fit and
 * overflow are measured in a real browser by tests/browser/hero.mjs. */

const html = fs.readFileSync('index.html', 'utf8');
const css = fs.readFileSync('assets/css/home-path.css', 'utf8');
const doc = new JSDOM(html).window.document;
const hero = doc.querySelector('.home-hero');

describe('the home hero', () => {
  it('is the giant-type hero, and none of the earlier layouts', () => {
    expect(hero.classList.contains('home-hero--type')).toBe(true);
    expect(html).not.toMatch(/home-hero__content|home-hero--scene|home-stops/);
  });

  it('has one heading, the headline itself, naming what you learn', () => {
    const h1s = doc.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(hero.getAttribute('aria-labelledby')).toBe(h1s[0].id);
    expect(h1s[0].textContent.replace(/\s+/g, ' ').trim()).toBe('Learn Python. One stop at a time.');
    expect(h1s[0].querySelector('.home-hero__word--art').textContent).toBe('Python.');
  });

  it('keeps the art decorative and out of the accessibility tree', () => {
    const summit = hero.querySelector('.home-summit');
    expect(summit.getAttribute('aria-hidden')).toBe('true');
    for (const img of summit.querySelectorAll('img')) expect(img.getAttribute('alt')).toBe('');
    // summit-3d.js swaps these two by course.
    expect(summit.querySelector('.home-summit__mountain .home-summit__art')).not.toBeNull();
    expect(summit.querySelector('.home-summit__moon')).not.toBeNull();
  });

  it('offers both ways in', () => {
    const links = [...hero.querySelectorAll('.home-cta-row a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/courses.html', '/units/unit-1/what-is-python.html']);
  });

  it('paints the art word for both courses and both themes, and falls back to ink', () => {
    const block = css.slice(css.indexOf('HERO — giant type'));
    expect((block.match(/--hero-fill: url\("data:image\/svg\+xml,/g) || []).length).toBe(4);
    expect(block).toMatch(/@media \(forced-colors: active\)/);
    expect(block).toMatch(/@supports not \(\(background-clip: text\)/);
    // The slow drift only runs where motion is welcome.
    const drift = block.indexOf('animation: hero-ridge-drift');
    expect(drift).toBeGreaterThan(block.indexOf('@media (prefers-reduced-motion: no-preference)'));
  });
});
