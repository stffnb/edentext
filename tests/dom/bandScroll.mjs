// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The ribbon band in a window narrower than its groups (RibbonScroll.svelte): a chevron on each
// side with more, pages on a click and hides at its end; the plain wheel turns it sideways but
// leaves a sideways wheel, an open menu and a band that fits alone; a control reached by Tab
// lands clear of the chevrons; a right-to-left interface mirrors it all; the chevrons read at
// 3:1 in every theme. run.mjs calls it; alone: `DOM_PORT=n node tests/dom/bandScroll.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, devServer, openApp } from '../browser.mjs';
import { textContrast } from './floatingContrast.mjs';

const state = () => {
  const b = document.querySelector('.ribbon-body'), rect = (s) => document.querySelector(s)?.getBoundingClientRect();
  const r = rect('.ribbon-body');
  return {
    pos: Math.abs(b.scrollLeft), max: b.scrollWidth - b.clientWidth, raw: b.scrollLeft,
    back: rect('.rb-scroll-back') ?? null, more: rect('.rb-scroll-more') ?? null, mid: r.left + r.width / 2,
  };
};

// Dispatches a wheel event on the band's centre and says whether the band took it.
const wheel = ([dx, dy, sel]) => {
  const el = sel ? document.querySelector(sel) : document.querySelector('.ribbon-body');
  const e = new WheelEvent('wheel', { deltaX: dx, deltaY: dy, bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  return e.defaultPrevented;
};

export async function bandScroll(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 700, height: 700 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'band scroll: ');
  const open = async (lang, theme = 'light', scale = null) => {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.evaluate(([l, th, s]) => {
      localStorage.setItem('edentext-app-language', l);
      localStorage.setItem('edentext-theme', th);
      localStorage.setItem('edentext-ai', JSON.stringify({ enabled: false }));
      if (s) localStorage.setItem('edentext-ui-scale', String(s)); else localStorage.removeItem('edentext-ui-scale');
    }, [lang, theme, scale]);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor && document.querySelector('.ribbon-body'), null, { timeout: 60_000 });
    await page.waitForTimeout(300);
  };
  const settle = async () => {
    await page.evaluate(() => delete document.querySelector('.ribbon-body').dataset.lastPos);
    await page.waitForTimeout(100);
    await page.waitForFunction(() => {
    const b = document.querySelector('.ribbon-body'), was = b.dataset.lastPos;
    b.dataset.lastPos = String(b.scrollLeft);
    return was === String(b.scrollLeft);
    }, null, { polling: 120, timeout: 5000 });
  };
  const S = () => page.evaluate(state);
  try {
    for (const [lang, rtl] of [['en', false], ['ar', true]]) {
      await open(lang);
      let s = await S();
      check(s.max > 50 && !!s.more && !s.back && s.pos === 0, `${lang}: a narrow window shows only the chevron to the more side (max ${s.max}, more ${!!s.more}, back ${!!s.back})`);
      check(!!s.more && (rtl ? s.more.right < s.mid : s.more.left > s.mid), `${lang}: that chevron sits on the ${rtl ? 'left' : 'right'}`);
      await page.locator('.rb-scroll-more').click();
      await settle();
      const one = await S();
      check(one.pos > 100 && (rtl ? one.raw < 0 : one.raw > 0), `${lang}: a click pages the band towards its end (${one.raw})`);
      check(!!one.back, `${lang}: the chevron back shows once scrolled`);
      for (let i = 0; i < 20 && (await S()).more; i++) { await page.locator('.rb-scroll-more').click(); await settle(); }
      s = await S();
      check(!s.more && !!s.back && Math.abs(s.pos - s.max) <= 1, `${lang}: at the end the more chevron goes (pos ${s.pos} of ${s.max})`);
      check(!!s.back && (rtl ? s.back.left > s.mid : s.back.right < s.mid), `${lang}: the back chevron sits on the ${rtl ? 'right' : 'left'}`);
      await page.locator('.rb-scroll-back').click();
      await settle();
      check((await S()).pos < s.pos - 100, `${lang}: the back chevron pages back`);

      await page.evaluate(() => { document.querySelector('.ribbon-body').scrollLeft = 0; });
      await settle();
      const took = await page.evaluate(wheel, [0, 120]);
      await settle();
      s = await S();
      check(took && s.pos >= 100 && (rtl ? s.raw < 0 : s.raw > 0), `${lang}: a plain wheel turns the band towards its end (${s.raw})`);
      check(!(await page.evaluate(wheel, [80, 10])), `${lang}: a sideways wheel is left to the browser`);
      // A real wheel through the engine, too.
      await page.evaluate(() => { document.querySelector('.ribbon-body').scrollLeft = 0; });
      const box = await page.locator('.ribbon-body').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 200);
      await page.waitForTimeout(300);
      check((await S()).pos > 50, `${lang}: a mouse wheel over the band scrolls it`);

      // An open menu keeps the wheel and the band holds still under it.
      await page.evaluate(() => { document.querySelector('.ribbon-body').scrollLeft = 0; });
      await page.locator('.ribbon-body [aria-haspopup]').first().click();
      await page.waitForSelector('.ribbon-body .ribbon-menu', { timeout: 3000 }).catch(() => {});
      const menuTook = await page.evaluate(wheel, [0, 120, '.ribbon-body .ribbon-menu']);
      const bandTook = await page.evaluate(wheel, [0, 120]);
      check(!menuTook && !bandTook && (await S()).pos === 0, `${lang}: with a menu open the wheel stays with it`);
      await page.keyboard.press('Escape');
      await page.mouse.click(350, 500);

      // Tab onto a control past the end: the browser brings it in, clear of the chevrons.
      await page.evaluate(() => { document.querySelector('.ribbon-body').scrollLeft = 0; });
      await settle();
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
        await page.keyboard.press(browser.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab');
        const seen = await page.evaluate(() => {
          const el = document.activeElement, b = document.querySelector('.ribbon-body').getBoundingClientRect(), r = el.getBoundingClientRect();
          return { probe: el.dataset.bandProbe ?? el.className, left: r.left - b.left, right: b.right - r.right };
        });
        check(seen.probe === 'next' && seen.left >= 30 && seen.right >= 30, `${lang}: Tab brings a hidden control in, clear of the chevrons (${JSON.stringify(seen)})`);
      } else check(false, `${lang}: no hidden control found to Tab onto`);
    }

    // Held down, the chevron glides on past its first page, to the end.
    await open('en');
    await page.setViewportSize({ width: 420, height: 700 });
    await page.waitForTimeout(300);
    const before = await S();
    const at = await page.locator('.rb-scroll-more').boundingBox();
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(400 + (before.max / 14) * 40);
    await page.mouse.up();
    await settle();
    const held = await S();
    check(before.max > 400 && Math.abs(held.pos - held.max) <= 1 && !held.more, `held down, the chevron scrolls on to the end (${held.pos} of ${held.max})`);

    // A band that fits: no chevron, the wheel goes on to the page.
    await page.setViewportSize({ width: 3800, height: 700 });
    await page.waitForTimeout(300);
    let s = await S();
    check(s.max <= 1 && !s.more && !s.back && !(await page.evaluate(wheel, [0, 120])), `a band that fits shows no chevron and leaves the wheel (max ${s.max})`);
    // A larger interface size overflows the same window, and the chevron follows.
    await page.setViewportSize({ width: 1700, height: 700 });
    await page.waitForTimeout(300);
    const plain = await S();
    await open('en', 'light', 1.75);
    s = await S();
    check(s.max > plain.max && !!s.more, `a larger interface size brings the chevron (max ${plain.max} → ${s.max})`);

    // The chevrons read at 3:1 in each theme.
    const faults = [];
    await page.setViewportSize({ width: 700, height: 700 });
    for (const theme of ['light', 'dark', 'allBlack']) {
      await open('en', theme);
      await page.locator('.rb-scroll-more').click();
      await settle();
      faults.push(...await page.evaluate(textContrast, [`${theme} band chevron`, '.rb-scroll', 3]));
    }
    check(faults.length === 0, `the band's chevrons read at 3:1 in light, dark and all black${faults.length ? `: ${faults.join(' | ')}` : ''}`);
  } finally {
    await page.evaluate(() => { localStorage.setItem('edentext-app-language', 'en'); localStorage.setItem('edentext-theme', 'light'); localStorage.removeItem('edentext-ui-scale'); }).catch(() => {});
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
