/* The home hero is giant type with the course art behind it. In a real
   browser, at every size: the headline is big, "Python." fits inside the
   page, nothing scrolls sideways, and on a laptop or wider the buttons are
   on the first screen. Run against npm run serve:
     node tests/browser/hero.mjs [base] */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://localhost:8080';
const browser = await chromium.launch();
try {
  // [width, height, minimum height of one headline line in px]
  for (const [w, h, minLine] of [[1920, 1080, 180], [1440, 900, 150], [1280, 800, 130], [1024, 768, 110], [768, 1024, 80], [390, 844, 44], [320, 640, 40]]) {
    for (const course of ['', 'data']) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      await ctx.addInitScript((c) => { try { localStorage.setItem('pypath.locale', 'en'); if (c) localStorage.setItem('pypath-course', c); } catch {} }, course);
      const page = await ctx.newPage();
      await page.goto(base + '/');
      await page.waitForSelector('.home-hero__title');
      if (course) await page.evaluate(() => document.documentElement.setAttribute('data-course', 'data'));
      await page.waitForTimeout(900);
      const m = await page.evaluate(() => {
        const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, h: b.height }; };
        const word = document.querySelector('.home-hero__word--art');
        const range = document.createRange(); range.selectNodeContents(word);
        const ink = range.getBoundingClientRect();
        return { word: r('.home-hero__word--art'), ink: { l: ink.left, r: ink.right }, cta: r('.home-cta-row'), vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth, fill: getComputedStyle(word).backgroundImage };
      });
      const tag = `${w}x${h}${course ? ' data' : ''}`;
      assert.ok(m.word.h >= minLine, `${tag}: headline line is ${Math.round(m.word.h)}px tall (wanted >= ${minLine})`);
      assert.ok(m.ink.l >= 0 && m.ink.r <= m.vw - 8, `${tag}: "Python." runs ${Math.round(m.ink.l)}..${Math.round(m.ink.r)} of ${m.vw}`);
      assert.ok(m.sw <= m.vw, `${tag}: page scrolls sideways (${m.sw} > ${m.vw})`);
      assert.ok(m.fill.startsWith('url("data:image/svg+xml'), `${tag}: the art word has its ridge fill`);
      if (w >= 1024) assert.ok(m.cta.b <= m.vh, `${tag}: buttons end at ${Math.round(m.cta.b)} of ${m.vh}`);
      console.log(`ok  ${tag}: line ${Math.round(m.word.h)}px, "Python." ends at ${Math.round(m.ink.r)}, buttons end at ${Math.round(m.cta.b)}`);
      await ctx.close();
    }
  }
} finally { await browser.close(); }
