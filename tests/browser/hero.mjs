/* The home hero is one full-bleed scene: the words in the sky, the summit
   below them, sized so the whole island is on the first screen, and every
   numbered stop a link sitting on its drawn circle. Run against npm run serve:
     node tests/browser/hero.mjs [base] */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://localhost:8080';
const browser = await chromium.launch();
const english = () => { try { localStorage.setItem('pypath.locale', 'en'); } catch {} };
try {
  // 1. The drawing fills its viewBox (no big empty margins around the island).
  const probe = await (await browser.newContext({ viewport: { width: 900, height: 900 } })).newPage();
  await probe.goto(`${base}/assets/img/summit-art.svg`);
  const fill = await probe.evaluate(() => {
    const svg = document.documentElement;
    // The island itself (not the clouds, sparkles and wind track around it).
    const el = svg.querySelector('#island');
    const b = el.getBBox();
    const m = el.getCTM();
    const x0 = b.x * m.a + m.e, x1 = (b.x + b.width) * m.a + m.e;
    const y0 = b.y * m.d + m.f, y1 = (b.y + b.height) * m.d + m.f;
    return { w: (x1 - x0) / innerWidth, h: (y1 - y0) / innerHeight, left: x0 / innerWidth, right: x1 / innerWidth, top: y0 / innerHeight, bottom: y1 / innerHeight };
  });
  assert.ok(fill.w >= 0.78 && fill.h >= 0.9, `the island fills ${(fill.w * 100).toFixed(0)}% x ${(fill.h * 100).toFixed(0)}% of its frame`);
  assert.ok(fill.left >= 0.02 && fill.right <= 0.98 && fill.top >= 0 && fill.bottom <= 1, 'the island stays inside its frame');
  console.log(`ok  island fills ${(fill.w * 100).toFixed(0)}% x ${(fill.h * 100).toFixed(0)}% of its frame`);

  // 2. In the hero it is large, inside the window, and clear of the title.
  for (const [w, h, minArt] of [[1440, 900, 440], [1280, 800, 340], [1024, 768, 330], [390, 844, 330]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    await ctx.addInitScript(english);
    const page = await ctx.newPage();
    await page.goto(base + '/');
    await page.waitForSelector('.home-summit__art');
    await page.waitForTimeout(600);
    const m = await page.evaluate(() => {
      const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width }; };
      const stops = [...document.querySelectorAll('.home-stop')].map((a) => { const b = a.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width }; });
      return { art: r('.home-summit__art'), title: r('.home-brand'), cta: r('.home-cta-row'), vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth, stops };
    });
    assert.ok(m.art.w >= minArt, `${w}px: art is ${Math.round(m.art.w)}px wide (wanted >= ${minArt})`);
    assert.ok(m.art.r <= m.vw + 1 && m.sw <= m.vw, `${w}px: nothing scrolls sideways`);
    // The words sit in the sky above the drawing, never on it.
    assert.ok(m.cta.b <= m.art.t + m.art.w * 0.04, `${w}px: buttons end at ${Math.round(m.cta.b)}, art starts at ${Math.round(m.art.t)}`);
    if (w >= 1024) {
      // The island (to ~93% of the frame) is on the first screen.
      assert.ok(m.art.t + m.art.w * 0.93 <= m.vh + 1, `${w}px: island ends at ${Math.round(m.art.t + m.art.w * 0.93)} of ${m.vh}`);
    }
    // Ten stops, each inside the drawing and big enough to tap.
    assert.equal(m.stops.length, 10, `${w}px: ten stop links`);
    for (const st of m.stops) {
      assert.ok(st.x >= m.art.l && st.x <= m.art.r && st.y >= m.art.t && st.y <= m.art.b, `${w}px: a stop sits outside the art`);
      assert.ok(st.w >= 24, `${w}px: a stop is ${Math.round(st.w)}px wide`);
    }
    console.log(`ok  ${w}px: art ${Math.round(m.art.w)}px, ends at ${Math.round(m.art.r)} of ${m.vw}`);
    await ctx.close();
  }
} finally { await browser.close(); }
