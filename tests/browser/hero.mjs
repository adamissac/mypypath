/* The home hero is PyPath centred over a ridge line. At every size: the name
   is large, centred, inside the window and clear of the ridges, the buttons
   are on the first screen, and nothing scrolls sideways. Run against
   npm run serve:
     node tests/browser/hero.mjs [base] */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://localhost:8080';
const browser = await chromium.launch();
try {
  // [width, height, minimum cap height of the name in px]
  for (const [w, h, minName] of [[1920, 1080, 170], [1440, 900, 140], [1280, 800, 120], [1024, 768, 100], [768, 1024, 80], [390, 844, 50], [320, 640, 40]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    await ctx.addInitScript(() => { try { localStorage.setItem('pypath.locale', 'en'); } catch {} });
    const page = await ctx.newPage();
    await page.goto(base + '/');
    await page.waitForSelector('.home-brand');
    await page.waitForTimeout(900);
    const m = await page.evaluate(() => {
      const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, h: b.height }; };
      const name = document.querySelector('.home-brand span');
      const range = document.createRange(); range.selectNodeContents(name);
      return { name: r(range), cta: r(document.querySelector('.home-cta-row')), ridges: r(document.querySelector('.home-hero__ridges')), vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth };
    });
    assert.ok(m.name.h >= minName, `${w}px: the name is ${Math.round(m.name.h)}px tall (wanted >= ${minName})`);
    assert.ok(m.name.l >= 8 && m.name.r <= m.vw - 8, `${w}px: the name runs ${Math.round(m.name.l)}..${Math.round(m.name.r)} of ${m.vw}`);
    assert.ok(Math.abs((m.name.l + m.name.r) / 2 - m.vw / 2) <= 12, `${w}px: the name is centred`);
    assert.ok(m.cta.b <= m.ridges.t + 24, `${w}px: the buttons end at ${Math.round(m.cta.b)}, the ridges start at ${Math.round(m.ridges.t)}`);
    assert.ok(m.cta.b <= m.vh, `${w}px: the buttons are on the first screen`);
    assert.ok(m.sw <= m.vw, `${w}px: nothing scrolls sideways`);
    console.log(`ok  ${w}x${h}: name ${Math.round(m.name.h)}px, ${Math.round(m.name.l)}..${Math.round(m.name.r)}, buttons end ${Math.round(m.cta.b)}`);
    await ctx.close();
  }
} finally { await browser.close(); }
