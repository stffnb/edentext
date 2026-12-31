// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Change recording under gestures only a browser has: each runs once without recording and once
// with it. Recorded, it is listed under the author, rejecting all gives the document from before
// and accepting all what the same gesture gives unrecorded.
// run.mjs takes the few in CORE; alone it runs all, or those a name part picks, SHOW=1 with the
// lists: `DOM_PORT=n node tests/dom/recordedGestures.mjs [name part]`.
import { pathToFileURL } from 'node:url';
import { MOD, checker, collectErrors, openApp, previewServer } from '../browser.mjs';

const BODY = '.tiptap-host .tiptap';
const ZONE = '.hf-zone .tiptap[contenteditable="true"]';
const COPY = process.platform === 'darwin' ? 'Alt' : 'Control';
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const text = (t, ...marks) => ({ type: 'text', text: t, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const cell = (t) => ({ type: 'tableCell', content: [p(t)] });
const table = { type: 'table', content: [{ type: 'tableRow', content: [cell('cell one'), cell('cell two')] }] };
const box = { type: 'textBox', attrs: { width: 240, height: 80 }, content: [p('inside the box')] };
const image = { type: 'image', attrs: { src: PIC, width: 160, height: 100 } };
const noted = [p('noted', { type: 'noteRef', attrs: { id: 'n1', kind: 'footnote', text: '1' } }), p('last'),
  { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'footnote', text: '1' }, content: [text('the note text')] }] }];
const three = [p('alpha bravo charlie delta'), p('echo foxtrot golf'), table, p('last')];

const CORE = ['text dragged out of a table cell', 'format painter, double click', 'Enter in an open header', 'a picture dragged', 'a picture resized', 'typing in a footnote'];

export async function recordedGestures(browser, port, check, pageErrors, only = CORE) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1400 }, locale: 'en-US', serviceWorkers: 'block' });
  await context.addInitScript(() => { localStorage.setItem('edentext-user-name', 'Tester'); localStorage.setItem('edentext-markup-change-place', 'pane'); });
  const page = await context.newPage();
  collectErrors(page, pageErrors, 'recorded gestures: ');
  page.on('console', (m) => { if (m.type() === 'error' && /track|record/i.test(m.text())) pageErrors.push(m.text().slice(0, 200)); });
  page.setDefaultTimeout(4000);
  const quiet = (ms = 150) => page.waitForTimeout(ms);
  const cmd = async (tab, name) => { await page.click(`[data-tab="${tab}"]`); await page.locator(`.ribbon-body [data-cmd="${name}"]:visible`).first().click(); await quiet(); };
  const spot = (word, from = 0, sel = BODY) => page.evaluate(([word, from, sel]) => {
    const { view } = document.querySelector(sel).editor;
    let pos = -1;
    view.state.doc.descendants((n, at) => { if (pos < 0 && n.isText && n.text.includes(word)) pos = at + n.text.indexOf(word) + (from < 0 ? word.length : from); });
    const c = view.coordsAtPos(pos, from < 0 ? -1 : 1);
    return { x: c.left, y: (c.top + c.bottom) / 2, pos };
  }, [word, from, sel]);
  // A press on selected text drags it only once held: on macOS an earlier move selects anew.
  const drag = async (a, b, key, hold = 0) => {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await quiet(hold);
    await page.mouse.move(a.x + 6, a.y + 3, { steps: 3 });
    if (key) await page.keyboard.down(key);
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await quiet(60);
    await page.mouse.up();
    if (key) await page.keyboard.up(key);
    await quiet(250);
  };
  const select = async (word, sel) => { await drag(await spot(word, 0, sel), await spot(word, -1, sel)); };
  // The selected word's middle, so the press takes the selection along.
  const move = async (word, to, key, from = 0, sel = BODY) => {
    await select(word, sel);
    const a = await spot(word, 0, sel), b = await spot(word, -1, sel);
    await quiet(300);
    await drag({ x: (a.x + b.x) / 2, y: a.y }, await spot(to, from, sel), key, 300);
  };
  const zone = async (kind, key) => {
    await page.locator(`.hf-zone.hf-${kind}`).first().dblclick();
    await page.waitForSelector(ZONE);
    await quiet(300);
    if (key) await page.keyboard.press(key);
  };
  const leave = async () => { await page.keyboard.press('Escape'); await quiet(200); };
  const typed = async (...keys) => { for (const k of keys) { k.startsWith('+') ? await page.keyboard.type(k.slice(1), { delay: 20 }) : await page.keyboard.press(k); await quiet(40); } };
  const click = async (word, from) => { const s = await spot(word, from); await page.mouse.click(s.x, s.y); await quiet(); };
  const pick = async (loc) => { await loc.click(); await quiet(); const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
  const styled = [p('plain words here'), p(text('strong', 'bold')), p('more words there'), p('last')];

  // The dropped text is selected still: on with it, to the end.
  const drag2 = async () => {
    await quiet(600);
    const mid = await page.evaluate((s) => { const { view } = document.querySelector(s).editor, { from, to } = view.state.selection, a = view.coordsAtPos(from, 1), b = view.coordsAtPos(to, -1); return { x: (a.left + b.left) / 2, y: (a.top + a.bottom) / 2 }; }, BODY);
    await drag(mid, await spot('last', 2), null, 300);
  };

  const GESTURES = [
    ['text dragged within its paragraph', three, () => move('bravo ', 'delta')],
    ['text dragged into another paragraph', three, () => move('bravo ', 'golf')],
    ['text dragged up into another paragraph', three, () => move('foxtrot ', 'charlie')],
    ['text dragged into a table cell', three, () => move('bravo', 'cell two', null, 5)],
    ['text dragged out of a table cell', three, () => move('cell', 'golf')],
    ['text dragged from one cell to another', three, () => move('cell', 'two', null, -1)],
    ['text dragged twice', three, async () => { await move('bravo ', 'golf'); await drag2(); }],
    ['several paragraphs dragged out of a cell', [p('alpha bravo'), { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('one one'), p('two two'), p('three')] }, cell('other')] }] }, p('last')], async () => {
      await drag(await spot('one one', 4), await spot('two two', 3)); await quiet(300);
      await drag(await spot('two two', 1), await spot('alpha', -1), null, 300);
    }],
    ['text copied by dragging', three, () => move('bravo ', 'golf', COPY)],
    ['text copied by dragging within its paragraph', three, () => move('bravo ', 'delta', COPY)],
    ['paragraphs dragged', [p('one one'), p('two two'), p('three three'), p('last')], async () => {
      await drag(await spot('one one'), await spot('two two', -1)); await quiet(300);
      const a = await spot('one one', 3);
      await drag(a, await spot('last', -1), null, 300);
    }],
    ['format painter, one click', styled, async () => { await click('strong', 3); await cmd('home', 'formatPainter'); await select('words here'); }],
    ['format painter, double click', styled, async () => {
      await click('strong', 3);
      await page.click('[data-tab="home"]');
      await page.locator('.ribbon-body [data-cmd="formatPainter"]:visible').dblclick();
      await select('plain'); await select('there');
      await page.keyboard.press('Escape');
    }],
    ['typing in an open header', three, async () => { await zone('header', 'End'); await typed('+ more'); await leave(); }],
    ['deleting in an open header', three, async () => { await zone('header', 'End'); await typed('Backspace', 'Backspace', 'Home', 'Delete'); await leave(); }],
    ['Enter in an open header', three, async () => { await zone('header', 'Home'); await typed('ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter', '+x'); await leave(); }],
    ['typing over a selection in an open footer', three, async () => { await zone('footer'); await select('Foot', ZONE); await typed('+New'); await leave(); }],
    ['Enter and typing in an open footer', three, async () => { await zone('footer', 'End'); await typed('Enter', '+second'); await leave(); }],
    ['text dragged in an open header', three, async () => { await zone('header'); await move('Head ', 'text', null, -1, ZONE); await leave(); }],
    ['a symbol from the picker', three, async () => {
      await click('bravo', 2); await cmd('insert', 'symbol');
      await page.locator('.char-cell:visible').first().click(); await quiet();
      await page.keyboard.press('Escape');
    }],
    ['a symbol over a selection', three, async () => {
      await select('bravo'); await cmd('insert', 'symbol');
      await page.locator('.char-cell:visible').first().click(); await quiet();
      await page.keyboard.press('Escape');
    }],
    ['AutoText over a selection', three, async () => { await select('bravo'); await autoText(); }],
    ['AutoText at the caret', three, async () => { await click('foxtrot', 3); await autoText(); }],
    ['AutoText by its shortcut', three, async () => { await click('golf', -1); await typed('+ sig', 'F3'); await quiet(300); }],
    ['a spelling suggestion', [p('A wrng word stands here'), p('last')], async () => {
      await page.waitForFunction((s) => { const { state } = document.querySelector(s).editor; return state.plugins.find((x) => x.key.startsWith('spellCheck$')).getState(state).set.find().length === 1; }, BODY, { timeout: 20_000 });
      const s = await spot('wrng', 2);
      await page.mouse.click(s.x, s.y, { button: 'right' });
      await page.locator('.cm-item.strong').first().click();
      await quiet();
    }],
    ['a merge field at the caret', three, async () => { await click('bravo', 2); await mergeField(); }],
    ['a merge field over a selection', three, async () => { await select('bravo'); await mergeField(); }],
    ['a picture dragged', [p('before ', image, ' after'), p('second line'), p('last')], async () => {
      const at = await pick(page.locator(`${BODY} img[src]`).first());
      await drag(at, await spot('second', -1));
    }],
    ['a picture copied by dragging', [p('before ', image, ' after'), p('second line'), p('last')], async () => {
      const at = await pick(page.locator(`${BODY} img[src]`).first());
      await page.keyboard.down(COPY);
      await drag(at, await spot('second', -1));
      await page.keyboard.up(COPY);
    }],
    ['a picture dragged twice', [p('before ', image, ' after'), p('second line'), p('third line'), p('last')], async () => {
      await drag(await pick(page.locator(`${BODY} img[src]`).first()), await spot('third', -1));
      await quiet(600);
      await drag(await pick(page.locator(`${BODY} img[src]`).last()), await spot('last', -1));
    }],
    ['a picture resized', [p('before ', image, ' after'), p('last')], async () => {
      await pick(page.locator(`${BODY} img[src]`).first());
      const h = await page.locator('.image-resize-se:visible').last().boundingBox();
      await drag({ x: h.x + h.width / 2, y: h.y + h.height / 2 }, { x: h.x + 50, y: h.y + 30 });
    }, 'unrecorded'],
    ['typing in a text box', [p('before ', box, ' after'), p('last')], async () => { await click('inside', 3); await typed('+new', 'End', 'Backspace', 'Enter', '+line'); }],
    ['typing in a footnote', noted, async () => { await click('note text', 4); await typed('+new ', 'End', 'Backspace'); }],
  ];
  const autoText = async () => {
    await cmd('insert', 'autoText');
    const menu = page.locator('.ribbon-menu:has(.rb-sub-wrap)');
    await menu.locator('.rb-sub-trigger', { hasText: 'AutoText' }).click();
    await menu.locator('.rb-submenu button', { hasText: 'Greeting' }).first().click();
    await quiet(300);
  };
  const mergeField = async () => { await cmd('references', 'mailMergeField'); await page.locator('.ribbon-menu button', { hasText: 'City' }).first().click(); await quiet(); };

  // The body and both zones, without what a record or a fresh id leaves.
  const held = async () => page.evaluate(([body]) => {
    const plain = (n) => {
      if (!n || typeof n !== 'object') return n;
      if (Array.isArray(n)) return n.map(plain);
      return Object.fromEntries(Object.entries(n).filter(([k, v]) => v != null && v !== false && !(k === 'marks' && !v.length)).map(([k, v]) => [k, plain(v)]));
    };
    const zones = ['header', 'footer'].map((k) => (document.querySelector(`.hf-layer .hf-zone.hf-${k}`)?.innerHTML ?? '').replace(/<br[^>]*>| (style|class|title)="[^"]*"/g, ''));
    return JSON.stringify([plain(document.querySelector(body).editor.getJSON()), zones]);
  }, [BODY]);
  const fill = async (content) => {
    await page.evaluate(([sel, content]) => document.querySelector(sel).editor.chain().setMeta('addToHistory', false).setContent({ type: 'doc', content }).run(), [BODY, content]);
    for (const [kind, words] of [['header', 'Head line text'], ['footer', 'Foot line']]) {
      await zone(kind, `${MOD}+a`);
      await typed('Backspace', `+${words}`);
      await leave();
    }
    await quiet(300);
  };
  const short = (s) => s.replace(/"(type|attrs|content|text)":/g, '').slice(0, 1500);
  try {
    await page.goto(`http://localhost:${port}/`);
    await page.waitForFunction((s) => document.querySelector(s)?.editor, BODY);
    // An AutoText and a merge source for the gestures that use one.
    await fill([p('Greeting from us'), p('last')]);
    await select('Greeting from us');
    await cmd('insert', 'autoText');
    await page.locator('.ribbon-menu .rb-sub-trigger', { hasText: 'AutoText' }).click();
    await page.locator('[data-cmd="autoTextSave"]:visible').click();
    await page.locator('dialog[open] [data-field="name"]').fill('Greeting');
    await page.locator('dialog[open] [data-field="shortcut"]').fill('sig');
    await page.keyboard.press('Enter');
    await quiet(300);
    await page.click('[data-tab="references"]');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-cmd="mailMergeSource"]:visible').first().click()]);
    await chooser.setFiles({ name: 's.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,City\nAnn,Rome\n') });
    await page.waitForSelector('[data-cmd="mailMergePreview"]:not([disabled])');

    for (const [name, content, act, kind] of GESTURES.filter(([n]) => (Array.isArray(only) ? only.includes(n) : n.includes(only)))) {
      try {
        await fill(content);
        const before = await held();
        await act();
        const plain = await held();
        await fill(content);
        await cmd('review', 'trackChanges');
        await act();
        const cards = await page.locator('.revisions-pane .card').allInnerTexts();
        const recorded = await held();
        if (process.env.SHOW) console.log(`${name}: ${cards.map((c) => c.replace(/\n+/g, ' / ')).join(' || ')}`);
        const works = plain !== before && recorded !== before;
        const listed = kind === 'unrecorded' ? !cards.length : cards.length > 0 && cards.every((c) => c.includes('Tester'));
        let rejected = recorded, accepted = recorded;
        if (cards.length) {
          await cmd('review', 'rejectAll');
          rejected = await held();
          await page.locator(BODY).focus();
          await page.keyboard.press(`${MOD}+z`);
          await quiet();
          if (await held() !== recorded) check(false, `${name}: undoing the reject gives the record back`);
          await cmd('review', 'acceptAll');
          accepted = await held();
        }
        const back = kind === 'unrecorded' || rejected === before, same = accepted === plain;
        check(works && listed && back && same, `recorded, ${name}: ${works ? 'works' : 'DID NOTHING'}, ${listed ? 'listed' : `NOT LISTED (${cards.length})`}, reject ${back ? 'ok' : 'WRONG'}, accept ${same ? 'ok' : 'WRONG'}`);
        if (process.env.SHOW && !(works && listed && back && same)) console.log(` before   ${short(before)}\n plain    ${short(plain)}\n recorded ${short(recorded)}\n rejected ${short(rejected)}\n accepted ${short(accepted)}`);
      } catch (err) {
        check(false, `recorded, ${name}: ${String(err).split('\n').slice(0, 4).join(' ')}`);
        await page.keyboard.press('Escape');
      }
      await page.click('[data-tab="review"]');
      if (await page.locator('[data-cmd="trackChanges"].active').count()) await cmd('review', 'trackChanges');
    }
  } finally {
    await context.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = +(process.env.DOM_PORT ?? 7971);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await recordedGestures(browser, port, check, pageErrors, process.argv[2] ?? '');
    check(!pageErrors.length, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
}
