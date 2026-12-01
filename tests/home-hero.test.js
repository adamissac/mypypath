import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

/* The home hero is the name over the range: PyPath centred in the sky, one
 * line and two buttons, and the ridge line along the bottom. The owner asked
 * for the floating island to go; these hold that shape. Layout and fit are
 * measured in a real browser by tests/browser/hero.mjs. */

const html = fs.readFileSync('index.html', 'utf8');
const doc = new JSDOM(html).window.document;
const hero = doc.querySelector('.home-hero');

describe('the home hero', () => {
  it('is the name over the range, with no floating island or stops', () => {
    expect(hero.classList.contains('home-hero--scene')).toBe(true);
    expect(hero.querySelector('.home-hero__ridges')).not.toBeNull();
    // The see-through range behind the name is decoration only: hidden from
    // assistive tech, and no links or text inside it.
    const range = hero.querySelector('svg.home-hero__range');
    expect(range).not.toBeNull();
    expect(range.getAttribute('aria-hidden')).toBe('true');
    expect(range.querySelectorAll('.home-hero__peak')).toHaveLength(3);
    expect(range.querySelector('.home-hero__snow')).not.toBeNull();
    expect(range.querySelector('.home-hero__pines')).not.toBeNull();
    expect(range.querySelector('a, text')).toBeNull();
    // The trail carries on out of the hero into the next section: decoration.
    const tourTrail = doc.querySelector('.home-tour > svg.home-tour__trail');
    expect(tourTrail).not.toBeNull();
    expect(tourTrail.getAttribute('aria-hidden')).toBe('true');
    expect(html).not.toMatch(/home-summit|home-stops|summit-3d\.js|hero-stops:begin/);
  });

  it('says PyPath, one line, and offers both ways in', () => {
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(hero.querySelector('h1.home-brand').textContent.trim()).toBe('PyPath');
    expect(hero.querySelector('.home-hero__headline').textContent.trim()).toBe('Two courses. One winding trail through Python.');
    expect(hero.querySelector('.home-hero__lead')).toBeNull();
    const links = [...hero.querySelectorAll('.home-cta-row a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/courses.html', '/units/unit-1/what-is-python.html']);
  });
});
