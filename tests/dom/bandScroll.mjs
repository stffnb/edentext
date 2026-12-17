// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The ribbon's two rows in a window narrower than they are (RibbonScroll.svelte): the band and
// the tab strip each get a chevron on each side with more, which pages on a click and hides at
// its end; the plain wheel turns the row sideways but leaves a sideways wheel, an open menu and a
// row that fits alone; a control reached by the keyboard lands clear of the chevrons; the strip
// keeps its open tab in view however it opened, and its collapse chevron pinned at the end; a
// right-to-left interface mirrors it all; the chevrons read at 3:1 in every theme. The wheel's
// steps, a fast macOS mouse's, slow notches' and a trackpad's alike, are followed without a jump,
// a stall or a step back to where they add up; the style gallery turns before the band.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/bandScroll.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, devServer, openApp } from '../browser.mjs';
import { textContrast } from './floatingContrast.mjs';

const BAND = { name: 'band', scroller: '.ribbon-body', host: '.ribbon-band' };
const STRIP = { name: 'strip', scroller: '.ribbon-tabs', host: '.strip-scroll' };

const state = ([scroller, host]) => {
  const b = document.querySelector(scroller), rect = (s) => document.querySelector(s)?.getBoundingClientRect();
  const r = b.getBoundingClientRect();
  return {
    pos: Math.abs(b.scrollLeft), max: b.scrollWidth - b.clientWidth, raw: b.scrollLeft,
    back: rect(`${host} > .rb-scroll-back`) ?? null, more: rect(`${host} > .rb-scroll-more`) ?? null, mid: r.left + r.width / 2,
  };
};

// Dispatches a wheel event on an element (the row by default) and says whether the row took it.
const wheel = ([scroller, dx, dy, sel]) => {
  const el = document.querySelector(sel ?? scroller);
  const e = new WheelEvent('wheel', { deltaX: dx, deltaY: dy, bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  return e.defaultPrevented;
};

// Wheel steps `deltas[i]` at `times[i]` ms over `sel` (the row by default), then `scroller`'s
// position each frame until it holds for 400 ms.
const follow = ([scroller, times, deltas, sel]) => new Promise((done) => {
  const b = document.querySelector(scroller), on = document.querySelector(sel ?? scroller), seen = [], at = [];
  times.forEach((ms, i) => setTimeout(() => on.dispatchEvent(new WheelEvent('wheel', { deltaY: deltas[i], bubbles: true, cancelable: true })), ms));
  let still = performance.now();
  const frame = (now) => {
    const p = Math.abs(b.scrollLeft);
    if (p !== seen.at(-1)) still = now;
    seen.push(p);
    at.push(now);
    if (now - still > 400 && now - at[0] > times.at(-1)) return done({ seen, at, max: b.scrollWidth - b.clientWidth });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
});

// Smooth: no step back, no stall (a still frame between steps of 10 px), and no step of 10 px or
// more at over 3× the speed of both its neighbours, as a step applied at once is. Smaller steps are
// rounding and timer jitter, so each neighbour gets 1 px more and the step 1 px less (WebKit rounds).
function smoothness({ seen, at }) {
  const steps = seen.slice(1).map((p, i) => p - seen[i]), dt = (i) => Math.max(1, at[i + 1] - at[i]);
  const v = (i) => (i < 0 || i >= steps.length ? 0 : (Math.abs(steps[i]) + 1) / dt(i));
  let spike = 0;
  steps.forEach((d, i) => { if (d >= 10) spike = Math.max(spike, (d - 1) / dt(i) / Math.max(1 / 16, v(i - 1), v(i + 1))); });
  const stall = steps.filter((d, i) => Math.abs(d) < 1 && steps[i - 1] >= 10 && steps[i + 1] >= 10).length;
  return { trace: steps.map((d, i) => `${Math.round(d)}/${Math.round(at[i + 1] - at[i])}`).join(' '), back: steps.filter((d) => d < -0.01).length, stall, spike: +spike.toFixed(2), top: Math.round(Math.max(...steps)), end: Math.round(seen.at(-1) * 10) / 10 };
}

// The measure itself, on traces of px moved/ms frame: runners' rounded glides pass, a jump between still frames fails.
const fromTrace = (t) => {
  const seen = [0], at = [0];
  for (const [d, ms] of t.split(' ').map((s) => s.split('/').map(Number))) { seen.push(seen.at(-1) + d); at.push(at.at(-1) + ms); }
  return { seen, at };
};
const SMOOTHNESS_CASES = [
  ['macOS runner WebKit, mouse', '0/4 0/16 0/19 2/19 1/10 1/21 4/12 1/19 6/18 9/17 17/15 28/15 49/19 88/15 76/18 75/18 60/17 43/19', true],
  ['local WebKit, trackpad', '2/16 2/17 4/13 2/20 2/16 3/17 2/16 1/17 1/16 0/17', true],
  ['steps applied at once', '0/18 4/15 0/17 8/17 0/17 12/16 24/18 0/17 40/15 80/15 120/18 120/17 80/17 40/16 0/17', false],
  ['a jump amid a slow glide', '2/16 2/16 3/17 40/16 3/16 2/16 1/17', false],
  ['notches applied at once', '0/15 0/18 120/17 0/15 0/19 120/16 0/17 0/17 120/18 0/16', false],
];
const isSmooth = (m) => m.back === 0 && m.stall === 0 && m.spike <= 3;
const smoothnessSelfCheck = (check) => {
  for (const [name, t, smooth] of SMOOTHNESS_CASES) {
    const m = smoothness(fromTrace(t));
    check(isSmooth(m) === smooth, `the smoothness measure calls ${name} ${smooth ? 'smooth' : 'a jump'} (spike ${m.spike}, ${m.stall} stalls)`);
  }
};

// A macOS mouse's accelerated pixel steps, notches 100 ms apart, a trackpad's 60 Hz stream with momentum.
const RUNS = {
  'a fast-spun mouse': { t: [0, 40, 75, 105, 130, 150, 166, 182, 198, 216, 240, 270, 310, 360], d: [4, 4, 8, 12, 24, 40, 80, 120, 120, 80, 40, 12, 4, 4] },
  'notches': { t: [0, 100, 200, 300], d: [120, 120, 120, 120] },
  'a trackpad': (() => { const t = [], d = []; for (let i = 0, v = 2; v >= 0.4; i++, v = i < 6 ? v + 4 : v * 0.93) { t.push(i * 16.7); d.push(+v.toFixed(2)); } return { t, d }; })(),
};

// How far an element lies inside a row, past the chevrons' 30 px on each side.
const clearance = ([scroller, sel]) => {
  const el = typeof sel === 'string' ? document.querySelector(sel) : document.activeElement;
  if (!el) return null;
  const b = document.querySelector(scroller).getBoundingClientRect(), r = el.getBoundingClientRect();
  return { left: Math.round(r.left - b.left), right: Math.round(b.right - r.right), id: el.id || el.className };
};
const clear = (c) => !!c && c.left >= 30 && c.right >= 30;

export async function bandScroll(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 700, height: 700 }, locale: 'en-US', serviceWorkers: 'block', reducedMotion: 'no-preference' });
  collectErrors(page, pageErrors, 'band scroll: ');
  const webkit = browser.browserType().name() === 'webkit';
  smoothnessSelfCheck(check);
  const open = async (lang, theme = 'light', scale = null) => {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.evaluate(([l, th, s]) => {
      localStorage.setItem('edentext-app-language', l);
      localStorage.setItem('edentext-theme', th);
      localStorage.setItem('edentext-ai', JSON.stringify({ enabled: false }));
      localStorage.removeItem('edentext-ribbon-collapsed');
      if (s) localStorage.setItem('edentext-ui-scale', String(s)); else localStorage.removeItem('edentext-ui-scale');
    }, [lang, theme, scale]);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor && document.querySelector('.ribbon-body'), null, { timeout: 60_000 });
    await page.waitForTimeout(300);
  };
  // Until a row's scroll position holds still.
  const settle = async (row = BAND) => {
    await page.evaluate((s) => delete document.querySelector(s).dataset.lastPos, row.scroller);
    await page.waitForTimeout(100);
    await page.waitForFunction((s) => {
      const b = document.querySelector(s), was = b.dataset.lastPos;
      b.dataset.lastPos = String(b.scrollLeft);
      return was === String(b.scrollLeft);
    }, row.scroller, { polling: 120, timeout: 5000 });
  };
  const S = (row = BAND) => page.evaluate(state, [row.scroller, row.host]);
  const toStart = async (row) => { await page.evaluate((s) => { document.querySelector(s).scrollLeft = 0; }, row.scroller); await settle(row); };
  const chevron = (row, side) => page.locator(`${row.host} > .rb-scroll-${side}`);

  // What both rows share: the chevrons, the wheel, a menu keeping it.
  async function edgeChecks(row, lang, rtl) {
    const tag = `${lang} ${row.name}`;
    await toStart(row);
    let s = await S(row);
    check(s.max > 50 && !!s.more && !s.back && s.pos === 0, `${tag}: a narrow window shows only the chevron to the more side (max ${s.max}, more ${!!s.more}, back ${!!s.back})`);
    check(!!s.more && (rtl ? s.more.right < s.mid : s.more.left > s.mid), `${tag}: that chevron sits on the ${rtl ? 'left' : 'right'}`);
    await chevron(row, 'more').click();
    await settle(row);
    const one = await S(row);
    check(one.pos > 100 && (rtl ? one.raw < 0 : one.raw > 0), `${tag}: a click pages the row towards its end (${one.raw})`);
    check(!!one.back, `${tag}: the chevron back shows once scrolled`);
    for (let i = 0; i < 20 && (await S(row)).more; i++) { await chevron(row, 'more').click(); await settle(row); }
    s = await S(row);
    check(!s.more && !!s.back && Math.abs(s.pos - s.max) <= 1, `${tag}: at the end the more chevron goes (pos ${s.pos} of ${s.max})`);
    check(!!s.back && (rtl ? s.back.left > s.mid : s.back.right < s.mid), `${tag}: the back chevron sits on the ${rtl ? 'right' : 'left'}`);
    await chevron(row, 'back').click();
    await settle(row);
    check((await S(row)).pos < s.pos - 100, `${tag}: the back chevron pages back`);

    await toStart(row);
    const took = await page.evaluate(wheel, [row.scroller, 0, 120]);
    await settle(row);
    s = await S(row);
    check(took && s.pos >= 100 && (rtl ? s.raw < 0 : s.raw > 0), `${tag}: a plain wheel turns the row towards its end (${s.raw})`);
    check(!(await page.evaluate(wheel, [row.scroller, 80, 10])), `${tag}: a sideways wheel is left to the browser`);
    // Each kind of wheel is followed smoothly to where its steps add up.
    for (const [kind, run] of Object.entries(RUNS)) {
      await toStart(row);
      const f = await page.evaluate(follow, [row.scroller, run.t, run.d]);
      const m = smoothness(f), want = Math.min(f.max, run.d.reduce((x, y) => x + y, 0));
      const ok = isSmooth(m) && m.top < Math.max(...run.d) && Math.abs(m.end - want) <= 1;
      check(ok, `${tag}: ${kind}, the row glides smoothly to ${Math.round(want)} (end ${m.end}, largest step ${m.top}, spike ${m.spike}, ${m.stall} stalls, ${m.back} back)${ok ? '' : `: ${m.trace}`}`);
    }
    // Half-pixel steps add up, though an engine keeps scrollLeft in whole pixels.
    await toStart(row);
    const halves = await page.evaluate(follow, [row.scroller, Array.from({ length: 40 }, (_, i) => i * 16), Array(40).fill(0.5)]);
    check(Math.abs(halves.seen.at(-1) - 20) <= 1, `${tag}: forty half-pixel steps move the row 20 px (${halves.seen.at(-1)})`);
    // Reduced motion: a notch jumps.
    await toStart(row);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const jump = await page.evaluate(([s]) => {
      const b = document.querySelector(s);
      b.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
      return Math.round(Math.abs(b.scrollLeft));
    }, [row.scroller]);
    // Back to Playwright's start, not null: null is the system's, and GitHub's macOS image turns Reduce motion on.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    check(Math.abs(jump - 100) <= 1, `${tag}: under reduced motion a notch moves at once (${jump})`);
    // A real wheel through the engine, too, over the row's first control.
    await toStart(row);
    const box = await page.locator(row.scroller).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(300);
    check((await S(row)).pos > 50, `${tag}: a mouse wheel over the row scrolls it`);

    // An open menu keeps the wheel and the row holds still under it.
    await toStart(row);
    await page.locator(`${row.scroller} [aria-haspopup]`).first().click();
    await page.waitForSelector(`${row.scroller} .ribbon-menu`, { timeout: 3000 }).catch(() => {});
    const menuTook = await page.evaluate(wheel, [row.scroller, 0, 120, `${row.scroller} .ribbon-menu`]);
    const rowTook = await page.evaluate(wheel, [row.scroller, 0, 120]);
    check(!menuTook && !rowTook && (await S(row)).pos === 0, `${tag}: with a menu open the wheel stays with it`);
    await page.keyboard.press('Escape');
    await page.mouse.click(350, 500);
  }

  try {
    for (const [lang, rtl] of [['en', false], ['ar', true]]) {
      await open(lang);
      await edgeChecks(BAND, lang, rtl);

      // Tab onto a control past the end: the browser brings it in, clear of the chevrons.
      await toStart(BAND);
      const target = await page.evaluate(() => {
        const b = document.querySelector('.ribbon-body'), br = b.getBoundingClientRect(), rtl = getComputedStyle(b).direction === 'rtl';
        const all = [...b.querySelectorAll('button:not(:disabled), input:not(:disabled)')].filter((el) => el.getClientRects().length && !el.closest('.ribbon-menu'));
        const i = all.findIndex((el) => { const r = el.getBoundingClientRect(); return rtl ? r.left < br.left : r.right > br.right; });
        if (i < 1) return -1;
        all[i - 1].dataset.bandProbe = 'prev';
        all[i].dataset.bandProbe = 'next';
        return i;
      });
      if (target > 0) {
        await page.keyboard.press('Shift');
        await page.evaluate(() => document.querySelector('[data-band-probe="prev"]').focus());
        // WebKit's Tab reaches only text fields, unless the system says otherwise; Option+Tab every control.
        await page.keyboard.press(webkit ? 'Alt+Tab' : 'Tab');
        const seen = await page.evaluate(() => {
          const el = document.activeElement, b = document.querySelector('.ribbon-body').getBoundingClientRect(), r = el.getBoundingClientRect();
          return { probe: el.dataset.bandProbe ?? el.className, left: r.left - b.left, right: b.right - r.right };
        });
        check(seen.probe === 'next' && seen.left >= 30 && seen.right >= 30, `${lang}: Tab brings a hidden control in, clear of the chevrons (${JSON.stringify(seen)})`);
      } else check(false, `${lang}: no hidden control found to Tab onto`);

      // Over the style gallery the wheel turns the gallery first, then the band from its end on.
      await toStart(BAND);
      const gal = await page.evaluate(([n]) => {
        const g = document.querySelector('.gallery-strip');
        g.scrollLeft = 0;
        for (let i = 0; i < n; i++) g.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
        return { max: g.scrollWidth - g.clientWidth };
      }, [1]);
      await page.waitForTimeout(500);
      let gs = await page.evaluate(() => ({ g: Math.abs(document.querySelector('.gallery-strip').scrollLeft), b: Math.abs(document.querySelector('.ribbon-body').scrollLeft) }));
      check(gal.max > 120 && Math.abs(gs.g - 120) <= 1 && gs.b === 0, `${lang}: a wheel notch over the style gallery turns the gallery, not the band (${JSON.stringify(gs)} of ${gal.max})`);
      await page.evaluate(([n]) => {
        const g = document.querySelector('.gallery-strip');
        for (let i = 0; i < n; i++) g.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
      }, [Math.ceil(gal.max / 120) + 1]);
      await page.waitForTimeout(400);
      await settle(BAND);
      gs = await page.evaluate(() => ({ g: Math.abs(document.querySelector('.gallery-strip').scrollLeft), b: Math.abs(document.querySelector('.ribbon-body').scrollLeft), max: document.querySelector('.ribbon-body').scrollWidth - document.querySelector('.ribbon-body').clientWidth }));
      const bandWant = Math.min(gs.max, 120 * (Math.ceil(gal.max / 120) + 2) - gal.max);
      check(Math.abs(gs.g - gal.max) <= 1 && Math.abs(gs.b - bandWant) <= 2, `${lang}: at the gallery's end the band takes the rest (${JSON.stringify(gs)}, band ${bandWant})`);

      // The tab strip, with a table's two contextual tabs at its end.
      await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.chain().focus().insertTable({ rows: 2, cols: 2 }).run());
      await page.waitForSelector('#ribbon-tab-tableLayout', { timeout: 5000 }).catch(() => {});
      await edgeChecks(STRIP, lang, rtl);
      // The click closing the menu left the table: the caret goes back into its first cell.
      await page.evaluate(() => {
        const ed = document.querySelector('.tiptap-host .tiptap').editor;
        let at = -1;
        ed.state.doc.descendants((n, pos) => { if (at < 0 && n.type.name === 'tableCell') at = pos + 2; return at < 0; });
        ed.chain().focus().setTextSelection(at).run();
      });
      await page.waitForSelector('#ribbon-tab-tableLayout', { timeout: 5000 }).catch(() => {});

      // A tab half under the chevron, clicked, opens and comes fully into view.
      await toStart(STRIP);
      check(!clear(await page.evaluate(clearance, ['.ribbon-tabs', '#ribbon-tab-tableLayout'])), `${lang}: the last contextual tab starts out of view`);
      const halfId = await page.evaluate(() => {
        const b = document.querySelector('.ribbon-tabs').getBoundingClientRect();
        const rtl = getComputedStyle(document.querySelector('.ribbon-tabs')).direction === 'rtl';
        // Some of it shows, but it reaches under the chevron and its fade.
        return [...document.querySelectorAll('.ribbon-tab')].find((t) => {
          const r = t.getBoundingClientRect();
          return rtl ? r.right > b.left + 6 && r.left < b.left + 36 : r.left < b.right - 6 && r.right > b.right - 36;
        })?.id;
      });
      const half = halfId && await page.evaluate(clearance, ['.ribbon-tabs', `#${halfId}`]);
      if (halfId && !clear(half)) {
        const tb = await page.locator(`#${halfId}`).boundingBox();
        await page.mouse.click(rtl ? tb.x + tb.width - 6 : tb.x + 6, tb.y + tb.height / 2);
        await settle(STRIP);
        const got = await page.evaluate(clearance, ['.ribbon-tabs', `#${halfId}`]);
        const picked = await page.evaluate((id) => document.getElementById(id).getAttribute('aria-selected'), halfId);
        check(picked === 'true' && clear(got), `${lang}: a clicked tab half out of view opens and scrolls clear of the chevrons (${halfId} ${JSON.stringify(half)} → ${JSON.stringify(got)})`);
      } else check(false, `${lang}: no tab half under the chevron (${halfId})`);
      // The arrows and Home walk the tabs; each one opened is brought into view.
      await page.locator('#ribbon-tab-tableLayout').focus();
      await page.keyboard.press('Home');
      await settle(STRIP);
      let c = await page.evaluate(clearance, ['.ribbon-tabs', '#ribbon-tab-home']);
      check(clear(c) || (await S(STRIP)).pos === 0, `${lang}: Home in the tab list brings the first tab back into view (${JSON.stringify(c)})`);
      await page.keyboard.press(rtl ? 'ArrowRight' : 'ArrowLeft');
      await settle(STRIP);
      c = await page.evaluate(clearance, ['.ribbon-tabs', '#ribbon-tab-tableLayout']);
      check(clear(c), `${lang}: an arrow wrapping to the last tab brings it into view (${JSON.stringify(c)})`);
      // The search (Alt+Q) comes into view, and a command it runs brings its tab into view.
      await page.locator('#ribbon-tab-review').click();
      await page.evaluate(() => window.dispatchEvent(new Event('odf-open-command-search')));
      await settle(STRIP);
      c = await page.evaluate(clearance, ['.ribbon-tabs', '.cmd-search input']);
      check(clear(c) && (await page.evaluate(() => document.activeElement?.matches('.cmd-search input'))), `${lang}: the search box, opened by its key, comes into view (${JSON.stringify(c)})`);
      check(!clear(await page.evaluate(clearance, ['.ribbon-tabs', '#ribbon-tab-home'])), `${lang}: the Home tab is out of view meanwhile`);
      await page.keyboard.type(lang === 'ar' ? 'غامق' : 'Bold');
      await page.waitForTimeout(200);
      await page.keyboard.press('Enter');
      await settle(STRIP);
      const homeNow = await page.evaluate(() => document.querySelector('#ribbon-tab-home').getAttribute('aria-selected'));
      c = await page.evaluate(clearance, ['.ribbon-tabs', '#ribbon-tab-home']);
      check(homeNow === 'true' && (clear(c) || (await S(STRIP)).pos === 0), `${lang}: a command from the search opens its tab in view (selected ${homeNow}, ${JSON.stringify(c)})`);
      // The collapse chevron stays pinned in the window whatever the strip shows.
      for (const end of [0, 1]) {
        await page.evaluate(([e]) => { const b = document.querySelector('.ribbon-tabs'); b.scrollLeft = e ? (getComputedStyle(b).direction === 'rtl' ? -1 : 1) * b.scrollWidth : 0; }, [end]);
        await settle(STRIP);
        const pin = await page.locator('.rb-collapse').boundingBox();
        check(!!pin && pin.x >= 0 && pin.x + pin.width <= 700 && (rtl ? pin.x < 40 : pin.x > 660), `${lang}: the collapse chevron stays at the strip's end (${pin && Math.round(pin.x)})`);
      }
      // Collapsed, the strip alone still scrolls with its chevrons; the collapse chevron brings the band back.
      await page.locator('.rb-collapse').click();
      await page.waitForTimeout(200);
      await toStart(STRIP);
      const lone = await S(STRIP);
      check(!(await page.$('.ribbon-body')) && !!lone.more, `${lang}: a collapsed ribbon's strip keeps its chevron`);
      await page.locator('.rb-collapse').click();
      await page.waitForSelector('.ribbon-body', { timeout: 3000 }).catch(() => {});
    }

    // Held down, the chevron glides on past its first page, to the end.
    await open('en');
    await page.setViewportSize({ width: 420, height: 700 });
    await page.waitForTimeout(300);
    const before = await S();
    const at = await chevron(BAND, 'more').boundingBox();
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(400 + (before.max / 14) * 40);
    await page.mouse.up();
    await settle();
    const held = await S();
    check(before.max > 400 && Math.abs(held.pos - held.max) <= 1 && !held.more, `held down, the chevron scrolls on to the end (${held.pos} of ${held.max})`);

    // Rows that fit: no chevron, the wheel goes on to the page.
    await page.setViewportSize({ width: 3800, height: 700 });
    await page.waitForTimeout(300);
    for (const row of [BAND, STRIP]) {
      const s = await S(row);
      check(s.max <= 1 && !s.more && !s.back && !(await page.evaluate(wheel, [row.scroller, 0, 120])), `a ${row.name} that fits shows no chevron and leaves the wheel (max ${s.max})`);
    }
    // A larger interface size overflows the same window, and the chevrons follow.
    await page.setViewportSize({ width: 1700, height: 700 });
    await page.waitForTimeout(300);
    const plain = await S();
    await open('en', 'light', 1.75);
    let s = await S();
    check(s.max > plain.max && !!s.more, `a larger interface size brings the band's chevron (max ${plain.max} → ${s.max})`);
    await page.setViewportSize({ width: 1200, height: 700 });
    await page.waitForTimeout(300);
    s = await S(STRIP);
    check(s.max > 50 && !!s.more, `at 1.75 in a 1200 px window the strip has its chevron (max ${s.max})`);

    // The chevrons read at 3:1 in each theme.
    const faults = [];
    await page.setViewportSize({ width: 700, height: 700 });
    for (const theme of ['light', 'dark', 'allBlack']) {
      await open('en', theme);
      await chevron(BAND, 'more').click();
      await chevron(STRIP, 'more').click();
      await settle();
      await settle(STRIP);
      faults.push(...await page.evaluate(textContrast, [`${theme} chevron`, '.rb-scroll', 3]));
    }
    check(faults.length === 0, `the chevrons read at 3:1 in light, dark and all black${faults.length ? `: ${faults.join(' | ')}` : ''}`);
  } finally {
    await page.evaluate(() => { localStorage.setItem('edentext-app-language', 'en'); localStorage.setItem('edentext-theme', 'light'); localStorage.removeItem('edentext-ui-scale'); localStorage.removeItem('edentext-ribbon-collapsed'); }).catch(() => {});
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185) + 2;
  const server = await devServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await bandScroll(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
