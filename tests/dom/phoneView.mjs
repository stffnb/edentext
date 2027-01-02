// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A phone opens a document in web view at its text's own size, one tap from the pages; nothing in
// it is wider than the screen, and a pane lies over the text. A desktop keeps all of its own.
// run.mjs calls it; alone: `DOM_PORT=n [BROWSER=webkit] node tests/dom/phoneView.mjs`.
import { pathToFileURL } from 'node:url';
import { devices } from 'playwright-core';
import { checker, openApp, previewServer } from '../browser.mjs';
import { fingers, lines, openPhone, phoneKeyboard, phoneOf, ready, setDoc } from './phone.mjs';

const BODY = '.tiptap-host .tiptap';
const VIEW = '.sb-view';
const t = (text) => ({ type: 'text', text });
const p = (...content) => ({ type: 'paragraph', content });
const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"/>').toString('base64')}`;
const box = (content, attrs) => ({ type: 'textBox', attrs: { width: 500, height: 80, ...attrs }, content: [p(t(content))] });
const DOC = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [t('Report')] },
    p(t('Body text that is read without a pinch and breaks over several lines on a phone.')),
    p({ type: 'image', attrs: { src: svg, width: 600, height: 300 } }),
    p(box('Off to the side', { wrap: 'through', wrapOffset: 9 })),
    { type: 'table', content: [0, 1, 2].map((r) => ({ type: 'tableRow', content: [0, 1, 2, 3, 4, 5].map((c) => ({ type: 'tableCell', content: [p(t(`Value ${r}.${c}`))] })) })) },
    ...Array.from({ length: 30 }, (_, i) => p(t(`Paragraph ${i + 1}, long enough to take more than one line of a phone screen.`))),
    { type: 'heading', attrs: { level: 1 }, content: [t('Second chapter')] },
    p(t('The end.')),
  ],
};

const look = (page) => page.evaluate((b) => {
  const body = document.querySelector(b), paper = body.closest('.paper'), sc = paper.closest('.editor');
  const para = body.querySelector('p'), scale = paper.getBoundingClientRect().width / paper.offsetWidth;
  return {
    view: paper.dataset.view ?? 'print', px: Math.round(parseFloat(getComputedStyle(para).fontSize) * scale * 10) / 10,
    over: Math.max(sc.scrollWidth - sc.clientWidth, document.documentElement.scrollWidth - innerWidth),
    wide: Math.round(sc.getBoundingClientRect().width), top: sc.scrollTop,
  };
}, BODY);
/** The caret's place, and what shows of the screen for it. */
const caret = (page) => page.evaluate((b) => {
  const { view, state } = document.querySelector(b).editor, at = view.coordsAtPos(state.selection.head), sc = view.dom.closest('.editor').getBoundingClientRect();
  return at.left >= 0 && at.right <= innerWidth && at.top >= sc.top && at.bottom <= sc.bottom;
}, BODY);
/** Position `by` characters into the first text that starts with `text`. */
const at = (page, text, by = 0) => page.evaluate(([b, text, by]) => {
  let pos = null;
  document.querySelector(b).editor.state.doc.descendants((n, at) => { if (pos === null && n.isText && n.text.startsWith(text)) pos = at + by; });
  return pos;
}, [BODY, text, by]);
const run = async (page, name, ...args) => {
  await page.evaluate(([b, name, args]) => document.querySelector(b).editor.chain().focus(undefined, { scrollIntoView: false })[name](...args).run(), [BODY, name, args]);
  await page.waitForTimeout(250);
};
async function command(page, tab, cmd) {
  await page.evaluate((tab) => {
    const el = [...document.querySelectorAll('.ribbon-tab')].find((e) => e.textContent.trim() === tab);
    if (el.getAttribute('aria-selected') !== 'true') el.click();
  }, tab);
  await page.waitForSelector(`.ribbon [data-cmd="${cmd}"]`, { state: 'attached' });
  await page.evaluate((cmd) => document.querySelector(`.ribbon [data-cmd="${cmd}"]`).click(), cmd);
  await page.waitForTimeout(400);
}

const phoneCdp = (page) => (page.context().browser().browserType().name() === 'chromium' ? page.context().newCDPSession(page) : null);

// A frame wider than the text, which web view draws smaller: it lands where the finger leaves it, and its
// top handle leaves its lower edge in place.
async function wideFrames(page, check, cdp) {
  const { drag, box } = fingers(page, cdp), bad = [], words = (n) => t('Some words that run beside the frame. '.repeat(n));
  for (const [name, attrs] of [['band', { wrap: 'topBottom', width: 500, height: 200, wrapOffset: 1 }], ['side', { wrap: 'right', width: 420, height: 200 }]]) for (const [what, dy] of [['move', 90], ['move', -40], ['n', -20]]) {
    await setDoc(page, { type: 'doc', content: [p(words(6)), p({ type: 'image', attrs: { src: svg, ...attrs } }, words(12))] });
    await page.evaluate((b) => { const ed = document.querySelector(b).editor; let at = -1; ed.state.doc.descendants((n, pos) => { if (n.type.name === 'image') at = pos; }); ed.chain().focus().setNodeSelection(at).run(); }, BODY);
    await page.waitForTimeout(300);
    const was = await box('.image-selected .image-rotor'), from = [was.x + was.w / 2, what === 'n' ? was.y - 3 : was.y + was.h / 2];
    await drag(from, [0, dy]);
    await page.waitForTimeout(200);
    const now = await box('.image-selected .image-rotor'), off = what === 'n' ? now.y + now.h - was.y - was.h : now.y - was.y - dy;
    if (Math.abs(off) > 2 || Math.abs(now.x - was.x) > 2 || (what === 'n' && now.h - was.h < 10)) bad.push(`${name} ${what} ${dy}: ${off.toFixed(1)}, ${(now.x - was.x).toFixed(1)}`);
  }
  check(!bad.length, `phone, web view: a frame drawn smaller lands and grows where the finger has it (${bad.join('; ') || 'all'})`);
}

// Tracked changes in web view: stepped through, accepted and refused with a finger.
async function trackedChanges(page, check, kb) {
  const text = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of a text`);
  await setDoc(page, { type: 'doc', content: text.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) }, 'start');
  // The first change asks for a name.
  await command(page, 'Review', 'trackChanges');
  if (await page.locator('dialog[open]').count()) { await page.locator('dialog[open] input').first().fill('Ada'); await page.keyboard.press('Enter'); await page.waitForTimeout(300); }
  const at = (line) => page.evaluate(([b, line]) => { const ed = document.querySelector(b).editor; let pos = 0, n = 0; ed.state.doc.forEach((node, p) => { if (++n === line) pos = p + node.nodeSize - 1; }); ed.commands.focus(pos); }, [BODY, line]);
  for (const line of [2, 20, 38]) { await at(line); await page.waitForTimeout(80); await kb.type(' new'); }
  await at(39);
  await page.waitForTimeout(80);
  await kb.backspace(4);
  await at(1);
  const tap = async (cmd) => {
    const el = page.locator(`.ribbon [data-cmd="${cmd}"]`).first();
    await el.scrollIntoViewIfNeeded();
    await el.tap();
    await page.waitForTimeout(400);
  };
  const place = () => page.evaluate((b) => {
    const { state, view } = document.querySelector(b).editor, pane = document.querySelector('.editor').getBoundingClientRect(), c = view.coordsAtPos(state.selection.from);
    return { line: state.selection.$from.parent.textContent, seen: c.top >= pane.top - 1 && c.bottom <= pane.bottom + 1 };
  }, BODY);
  const line = async (n) => (await lines(page)).map((l) => l.replace('|', ''))[n - 1];
  const steps = [];
  for (let i = 0; i < 4; i++) { await tap('nextChange'); steps.push(await place()); }
  check(steps.map((s) => /^Line (\d+)/.exec(s.line)?.[1]).join() === '2,20,38,39' && steps.every((s) => s.seen), `changes: Next goes to each and shows it (${JSON.stringify(steps)})`);
  await tap('prevChange');
  const back = await place();
  check(/^Line 38/.test(back.line) && back.seen, `changes: Previous goes back (${JSON.stringify(back)})`);
  await tap('reject');
  await tap('acceptAll');
  const left = await page.evaluate((b) => { let n = 0; document.querySelector(b).editor.state.doc.descendants((node) => { n += node.marks.filter((m) => /insertion|deletion/i.test(m.type.name)).length; }); return n; }, BODY);
  const got = [await line(2), await line(20), await line(38), await line(39)];
  check(got[2] === 'Line 38 of a text', `changes: Reject takes the insertion out (${got})`);
  check(got[0] === 'Line 2 of a text new' && got[1] === 'Line 20 of a text new' && got[3] === 'Line 39 of a ' && !left, `changes: Accept All keeps the rest (${got}, ${left} left)`);
  await command(page, 'Review', 'trackChanges');
}

// Find & Replace over the screen keyboard: each match is seen whole, off the bar, upright and on its side.
async function findOverKeyboard(page, check) {
  const text = (i) => `Entry ${i + 1} is long enough to break over two lines of a phone, with its word at the end: plum`;
  await setDoc(page, { type: 'doc', content: Array.from({ length: 24 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: text(i) }] })) }, 'start');
  const size = page.viewportSize();
  const hit = () => page.evaluate(() => {
    const q = [...(CSS.highlights?.get('search-match-current') ?? [])][0], el = document.querySelector('.search-match-current');
    const range = document.createRange();
    if (q) { range.setStart(q.startContainer, q.startOffset); range.setEnd(q.endContainer, q.endOffset); }
    const r = (q ? range : el)?.getBoundingClientRect(), pane = document.querySelector('.editor').getBoundingClientRect();
    const on = r && document.elementFromPoint(r.left + 2, r.bottom - 2), count = document.querySelector('.fb-count').textContent.trim();
    return { count, seen: !!r && r.top >= pane.top && r.bottom <= pane.bottom && !!on?.closest('.tiptap') };
  });
  const tap = async (sel) => { await page.locator(`.find-bar ${sel}`).first().tap(); await page.waitForTimeout(120); };
  for (const [how, w, h] of [['upright', size.width, 420], ['on its side', 800, 210]]) {
    await page.setViewportSize({ width: w, height: h });
    await command(page, 'Home', 'replace');
    await page.locator('.find-bar input').first().fill('plum');
    await page.locator('.find-bar input').nth(1).fill('pear');
    const hidden = [];
    const look = async (step) => { const at = await hit(); if (!at.seen) hidden.push(`${step} ${at.count}`); };
    for (let i = 0; i < 8; i++) { await tap('[aria-label^="Next"]'); await look('next'); }
    for (let i = 0; i < 12; i++) { await tap('[aria-label^="Previous"]'); await look('previous'); }
    for (let i = 0; i < 4; i++) { await tap('button:text-is("Replace")'); await look('replace'); }
    check(!hidden.length, `phone ${how}, over the keyboard each match is seen beside the bar (${hidden})`);
    await tap('.fb-close');
  }
  const pears = (await lines(page)).filter((l) => l.replace('|', '').endsWith('pear')).length;
  check(pears === 8, `phone, Replace takes the match that shows, one at a time (${pears})`);
  await page.setViewportSize(size);
}

// What the ribbon opens: each of its controls comes onto the small screen, by scrolling at most.
async function opensWhole(page, check) {
  const size = page.viewportSize(), upright = [size.width, 420], side = [800, 210];
  await setDoc(page, { type: 'doc', content: [p(t('A table')), ...DOC.content.filter((n) => n.type === 'table'), p(t('End'))] }, await at(page, 'A table', 1) ?? 1);
  for (const [what, [w, h], tab, opener, panel, inTable] of [
    ['styles', upright, 'home', '.gallery-more', '.gallery-menu'],
    ['table styles', upright, 'tableDesign', '.style-picker button[aria-expanded]', '.tsp-dropdown', true],
    ['AutoCorrect', upright, 'review', '[data-cmd="autoCorrect"]', 'dialog[open]'],
    ['font colour, on its side', side, 'home', '[data-cmd="fontColor"] button:last-of-type', '.color-dropdown'],
    ['link, on its side', side, 'insert', '[data-cmd="link"]', '.lk'],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(([b, pos]) => document.querySelector(b).editor.commands.setTextSelection(pos), [BODY, inTable ? await at(page, 'Value 1.1', 2) : 2]);
    await page.locator(`.ribbon-tab[data-tab="${tab}"]`).first().tap();
    await page.locator(`.ribbon-body ${opener}`).first().tap();
    await page.waitForTimeout(300);
    const off = await page.evaluate((panel) => {
      const root = [...document.querySelectorAll(panel)].find((e) => e.checkVisibility()), out = [];
      const all = [...root.querySelectorAll('button, input, select')].filter((e) => e.checkVisibility());
      for (const e of all) {
        e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const r = e.getBoundingClientRect(), on = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        if (r.left < 0 || r.right > innerWidth || !(e.contains(on) || e.closest('label')?.contains(on))) out.push(e.textContent.trim().slice(0, 16) || e.ariaLabel || e.type);
      }
      return all.length ? out : ['nothing'];
    }, panel);
    check(!off.length, `phone, ${what}: every control comes onto the screen (${off.slice(0, 4)}, ${off.length})`);
    const close = page.locator(panel).getByRole('button', { name: /^(Close|Cancel)$/ }).first();
    if (await close.count()) await close.tap(); else await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }
  await page.setViewportSize(size);
}

// The pages and back: the line read stays, and so does a caret in sight.
async function viewsKeepThePlace(page, check) {
  const turn = async () => { await page.locator(VIEW).tap(); await page.waitForTimeout(600); };
  const top = () => page.evaluate(() => Math.round(document.querySelector('.editor').scrollTop));
  const scroll = async (to) => { await page.evaluate((to) => { document.querySelector('.editor').scrollTop = to; }, to); await page.waitForTimeout(250); };
  await setDoc(page, { type: 'doc', content: Array.from({ length: 70 }, (_, i) => p(t(`Entry ${i + 1}, long enough to break over two or three lines of the small screen of a phone, not of a page.`))) }, 'start');
  const went = [];
  for (const to of [700, 1600]) { await scroll(to); const from = await top(); await turn(); await turn(); went.push((await top()) - from); }
  check(went.every((by) => Math.abs(by) < 3), `phone, the pages and back show the same lines (moved by ${went})`);
  await page.evaluate(([b, pos]) => document.querySelector(b).editor.commands.focus(pos), [BODY, await at(page, 'Entry 20,', 4)]);
  await page.waitForTimeout(250);
  await turn();
  const first = await caret(page);
  await scroll((await top()) - 60);
  await turn();
  check(first && await caret(page), `phone, a caret in sight is in sight in the other view (${first})`);
}
const until = (page, view) => page.waitForFunction(([b, view]) => (document.querySelector(b).closest('.paper').dataset.view ?? 'print') === view, [BODY, view]);

export async function phoneView(browser, port, check, pageErrors) {
  if (!phoneOf(browser)) return;
  const { context, page } = await openPhone(browser, port, pageErrors, 'phone view: ', null);
  const reload = async () => { await page.reload({ waitUntil: 'load' }); await ready(page); await page.waitForTimeout(300); };
  try {
    await trackedChanges(page, check, await phoneKeyboard(page));
    await findOverKeyboard(page, check);
    await opensWhole(page, check);
    await viewsKeepThePlace(page, check);
    await page.evaluate(() => localStorage.removeItem('edentext-phone-view'));
    await setDoc(page, DOC, 3);
    await page.waitForTimeout(300);
    let now = await look(page);
    check(now.view === 'web' && now.px === 16 && now.over <= 0, `phone, a document opens in web view at 12 pt, as wide as the screen (${JSON.stringify(now)})`);
    const held = await page.evaluate((b) => {
      const body = document.querySelector(b), table = body.querySelector('.tableWrapper');
      const frames = [...body.querySelectorAll('.image-node, .textbox-node')].map((e) => e.getBoundingClientRect());
      return { frames: frames.map((r) => [Math.round(r.left), Math.round(r.right), Math.round(r.width / r.height * 10) / 10]), screen: innerWidth, cell: Math.round(table.querySelector('td').getBoundingClientRect().width), scrolls: table.scrollWidth > table.clientWidth };
    }, BODY);
    check(held.frames.length === 2 && held.frames.every(([l, r]) => l >= 0 && r <= held.screen) && held.frames[0][2] === 2, `phone, web view shows a wide picture and a box off to the side whole (${JSON.stringify(held)})`);
    await wideFrames(page, check, await phoneCdp(page));
    await setDoc(page, DOC, 3);
    await page.waitForTimeout(300);
    check(held.scrolls && held.cell > 70, 'phone, web view scrolls a table of many columns in its own place');
    check(!(await page.evaluate(() => localStorage['edentext-phone-view'])), 'phone, the view it starts in is not kept as a choice');

    // The caret in a column out of sight, and at the foot of the text.
    await run(page, 'setTextSelection', await at(page, 'Value 1.5', 9));
    await page.keyboard.type('!');
    await page.waitForTimeout(200);
    check(await caret(page), 'phone, web view follows the caret into a column out of sight');
    await run(page, 'setTextSelection', await at(page, 'The end.', 8));
    await page.keyboard.type('!');
    await page.waitForTimeout(200);
    check(await caret(page), 'phone, web view follows the caret to the foot of the text');

    // Two notes, one under the other under the text.
    for (const text of ['Body text', 'The end.']) {
      await run(page, 'setTextSelection', await at(page, text, 4));
      await run(page, 'insertNote', 'footnote');
    }
    const notes = await page.evaluate((b) => [...document.querySelectorAll(`${b} .note[data-note-kind='footnote']`)].map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.bottom)]), BODY);
    const end = await page.evaluate((b) => [...document.querySelectorAll(`${b} > p`)].at(-1).getBoundingClientRect().bottom, BODY);
    check(notes.length === 2 && notes[0][0] >= end && notes[1][0] >= notes[0][1] - 1, `phone, web view lists the footnotes under the text (${JSON.stringify(notes)}, text to ${Math.round(end)})`);

    // A header: on its page, and back.
    await command(page, 'Insert', 'header');
    await page.waitForSelector('.hf-active .tiptap');
    await page.keyboard.type('Head');
    now = await look(page);
    check(now.view === 'print' && await page.locator('.hf-active').first().isVisible(), 'phone, a header is edited on its page');
    await page.evaluate(() => document.querySelector('.hf-bar-done').click());
    await until(page, 'web');
    check(!(await page.evaluate(() => localStorage['edentext-phone-view'])), 'phone, after a header web view is back');

    // Turned, it stays; one tap brings the pages, and that is kept.
    const { width, height } = page.viewportSize();
    await page.setViewportSize({ width: height, height: 360 });
    await page.waitForTimeout(300);
    now = await look(page);
    check(now.view === 'web' && now.over <= 0, `phone, turned on its side it keeps the view (${JSON.stringify(now)})`);
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    await page.locator(VIEW).tap();
    await until(page, 'print');
    await page.waitForTimeout(400);
    now = await look(page);
    check(now.px < 9 && now.px > 6, `phone, one tap shows the pages, the page as wide as the screen (${JSON.stringify(now)})`);
    await reload();
    check((await look(page)).view === 'print', 'phone, the pages chosen are there on the next start');
    await page.locator(VIEW).tap();
    await until(page, 'web');
    await page.waitForTimeout(300);
    check((await look(page)).px === 16, 'phone, back in web view the text has its own size');

    // Panes over the text, one at a time.
    await page.evaluate((b) => { document.querySelector(b).closest('.editor').scrollTop = 200; }, BODY);
    const before = await look(page);
    const panes = () => page.evaluate(() => [...document.querySelectorAll('.editor-row > aside')].map((e) => e.className.split(' ')[0]).join());
    await command(page, 'View', 'navigator');
    const over = await look(page);
    const pane = await page.evaluate(() => {
      const e = document.querySelector('.navigator-pane'), r = e.getBoundingClientRect(), x = e.querySelector('header .close, header button:last-of-type').getBoundingClientRect();
      return { left: r.left, right: r.right, focus: e.contains(document.activeElement), close: Math.min(x.width, x.height) };
    });
    check(JSON.stringify(over) === JSON.stringify(before), `phone, a pane leaves the text its size and place (${JSON.stringify(before)} ${JSON.stringify(over)})`);
    check(pane.left >= 40 && pane.right <= page.viewportSize().width + 1 && pane.focus && pane.close >= 40, `phone, a pane leaves a strip to tap, takes the focus and has a close button for a finger (${JSON.stringify(pane)})`);
    await page.touchscreen.tap(15, 400);
    await page.waitForTimeout(200);
    check(!(await panes()), `phone, a tap beside a pane closes it (${await panes()})`);
    await command(page, 'View', 'navigator');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check(!(await panes()), 'phone, Escape closes a pane');
    await command(page, 'View', 'navigator');
    await page.locator('.navigator-pane [role=treeitem]').last().tap({ position: { x: 60, y: 10 } });
    await page.waitForTimeout(500);
    const chapter = await page.evaluate((b) => [...document.querySelectorAll(`${b} h1`)].at(-1).getBoundingClientRect().top, BODY);
    check(!(await panes()) && chapter > 0 && chapter < page.viewportSize().height, 'phone, a jump from the navigator shows where it led');

    // Comments and changes without a margin for balloons.
    await page.evaluate(() => localStorage.setItem('edentext-user-name', 'Ann'));
    const from = await at(page, 'Body text');
    await page.evaluate(([b, from]) => document.querySelector(b).editor.chain().setTextSelection({ from, to: from + 9 }).addComment({ author: 'Ann', text: 'Shorter?' }).setTextSelection(1).run(), [BODY, from]);
    await page.waitForTimeout(300);
    now = await look(page);
    check(now.over <= 0 && !(await panes()), `phone, a comment does not widen the text (${JSON.stringify(now)})`);
    await page.locator(`${BODY} .pm-comment`).first().scrollIntoViewIfNeeded();
    await page.locator(`${BODY} .pm-comment`).first().tap();
    await page.waitForTimeout(400);
    check((await panes()) === 'comments-pane' && (await page.locator('.comments-pane').innerText()).includes('Shorter?'), `phone, a tap on commented text shows the comment (${await panes()})`);
    await command(page, 'View', 'navigator');
    check((await panes()) === 'navigator-pane', `phone, one pane at a time (${await panes()})`);
    await reload();
    check(!(await panes()), 'phone, no pane covers the text on a start');

    // The rest of the panes and a real print view keep their hands off what is stored.
    check((await page.evaluate(() => localStorage['edentext-view-mode'] ?? '')) === '', 'phone, the desktop view setting is left alone');
  } finally {
    await context.close();
  }

  // A desktop, a narrow window of it too, a tablet, and a host page's frame.
  for (const [what, opts, path, view] of [
    ['a desktop', { viewport: { width: 1280, height: 800 } }, '', 'print'],
    ['a narrow desktop window', { viewport: { width: 420, height: 800 } }, '', 'print'],
    ['a tablet', { viewport: { width: 820, height: 1180 }, screen: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }, '', 'print'],
    ['a phone in a host page', devices[phoneOf(browser)], '?embed=1', 'print'],
  ]) {
    const other = await browser.newContext({ ...opts, locale: 'en-US', serviceWorkers: 'block' });
    try {
      const page = await other.newPage();
      await page.goto(`http://localhost:${port}/${path}`, { waitUntil: 'load' });
      await ready(page);
      await setDoc(page, DOC, 3);
      const now = await look(page);
      check(now.view === view && !(await page.locator(VIEW).count()), `${what} opens on its pages (${JSON.stringify(now)})`);
      if (what !== 'a desktop') continue;
      await command(page, 'View', 'navigator');
      const beside = await look(page);
      check(beside.wide < now.wide - 200 && !(await page.locator('.pane-cover').count()), `a desktop docks a pane beside the page (${beside.wide} of ${now.wide})`);
      await page.reload({ waitUntil: 'load' });
      await ready(page);
      check(await page.locator('.navigator-pane').count() === 1, 'a desktop has its pane back after a reload');
    } finally {
      await other.close();
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(PORT);
  const { browser, pageErrors } = await openApp(PORT);
  try {
    await phoneView(browser, PORT, check, pageErrors);
    check(!pageErrors.length, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
