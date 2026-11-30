import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { stopPositions } from '../scripts/build-hero-stops.mjs';

/* The home hero's unit stops are links laid over the circles drawn in
 * summit-art.svg. They are generated from the art and courses.json so they
 * can never point at empty sky or at the wrong unit. */

const html = fs.readFileSync('index.html', 'utf8');
const courses = JSON.parse(fs.readFileSync('assets/data/courses.json', 'utf8')).courses;

describe('the hero stops', () => {
  it('are current with the artwork and the course list', () => {
    expect(() => execFileSync('node', ['scripts/build-hero-stops.mjs', '--check'], { stdio: 'pipe' })).not.toThrow();
  });

  it('are ten, inside the drawing, in climbing order', () => {
    const stops = stopPositions(fs.readFileSync('assets/img/summit-art.svg', 'utf8'));
    expect(stops).toHaveLength(10);
    for (const s of stops) {
      expect(s.left).toBeGreaterThan(5); expect(s.left).toBeLessThan(95);
      expect(s.top).toBeGreaterThan(5); expect(s.top).toBeLessThan(95);
    }
    // The summit, unit 10, is the highest stop.
    expect(Math.min(...stops.map((s) => s.top))).toBe(stops[9].top);
  });

  it('each link to its own unit and say which one', () => {
    const links = [...html.matchAll(/<a class="home-stop[^"]*" href="([^"]+)"[^>]*><span class="home-stop__label"><b>Unit (\d+)<\/b> ([^<]+)<\/span><\/a>/g)];
    expect(links).toHaveLength(10);
    links.forEach(([, href, n, title], i) => {
      expect(href).toBe(`/units/unit-${i + 1}.html`);
      expect(Number(n)).toBe(i + 1);
      expect(title.replace(/&amp;/g, '&')).toBe(courses[0].units[i].title);
      expect(fs.existsSync(href.slice(1))).toBe(true);
    });
  });

  it('sit in a labelled navigation region, and the old side-by-side layout is gone', () => {
    expect(html).toMatch(/<nav class="home-stops" aria-label="Python Foundations units">/);
    expect(html).toMatch(/<section class="home-hero home-hero--scene"/);
    expect(html).not.toMatch(/home-hero__content/);
  });
});
