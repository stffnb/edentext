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
const LONG = 'Some words that run beside the frame. '.repeat(10);
const image = { type: 'image', attrs: { src: PIC, width: 160, height: 100 } };
const noted = [p('noted', { type: 'noteRef', attrs: { id: 'n1', kind: 'footnote', text: '1' } }), p('last'),
  { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'footnote', text: '1' }, content: [text('the note text')] }] }];
const frame = (kind, wrap, more = {}) => (kind === 'picture' ? { type: 'image', attrs: { src: PIC, width: 160, height: 100, wrap, ...more } }
  : { type: 'textBox', attrs: { width: 160, height: 100, wrap, ...(kind === 'shape' ? { shapeKind: 'ellipse', fillColor: '#ffeeaa' } : {}), ...more }, content: [p('inside')] });
// One frame in the first of a few paragraphs, two more pages' worth of place below.
const paged = (f) => [p(f, 'first line here'), p('second line'), p('third line'), p('fourth line'), p('fifth line'), p('sixth line'), p('seventh line'), p('eighth line'), p('ninth line'),
  { ...p('page two line'), attrs: { pageBreakBefore: 'page' } }, p('page two next'), p('page two more'), p('last')];
const three = [p('alpha bravo charlie delta'), p('echo foxtrot golf'), table, p('last')];

const CORE = ['text dragged out of a table cell', 'format painter, double click', 'Enter in an open header', 'a picture dragged', 'a text box beside the text dragged to another page', 'a picture resized', 'a text box beside the text drawn taller above its paragraph', 'typing in a footnote'];

export async function recordedGestures(browser, port, check, pageErrors, only = CORE) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1700 }, locale: 'en-US', serviceWorkers: 'block' });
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

  // The last frame's top to a little above the word: a box is held by its edge, a shape by its
  // fill. It must then stand there, whatever paragraph holds it.
  // Clear of the handles a selected one has.
  const grip = (kind, b) => (kind === 'picture' ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : { x: b.x + b.width * 0.4, y: b.y + (kind === 'shape' ? 4 : 1) });
  const FRAMES = `${BODY} img[src]:visible, ${BODY} .textbox-rotor:visible`;
  let landed = true;
  const carry = async (kind, to, dx, key) => {
    const b = await page.locator(FRAMES).last().boundingBox(), t = await spot(to);
    const a = grip(kind, b);
    if (key) await page.keyboard.down(key);
    await drag(a, { x: a.x + dx, y: a.y + t.y - 4 - b.y });
    if (key) await page.keyboard.up(key);
    await quiet(500);
    const now = await page.locator(FRAMES).last().boundingBox();
    landed &&= Math.abs(now.y - t.y + 4) < 4 && Math.abs(now.x - b.x - dx) < 4;
    if (process.env.SHOW && !landed) console.log(`   dropped at ${b.x + dx}/${t.y - 4}, stands at ${now.x}/${now.y}`);
  };
  const KINDS = ['picture', 'text box', 'shape'];
  const FREE = KINDS.flatMap((kind) => [
    ...[['beside the text', 'left', {}, 'undo'], ['between the lines', 'topBottom', {}, 'undo flow'], ['in front of the text', 'through', { inFront: true, wrapOffset: 4, wrapOffsetY: 0.5 }, 'undo unrecorded'], ['behind the text', 'through', { inFront: false, wrapOffset: 4, wrapOffsetY: 0.5 }, 'undo unrecorded']]
      .flatMap(([how, wrap, more, opts]) => [['another paragraph', 'eighth'], ['another page', 'page two next']]
        .map(([where, to]) => [`a ${kind} ${how} dragged to ${where}`, paged(frame(kind, wrap, more)), () => carry(kind, to, 30), opts])),
    ...[['beside', 'left', {}], ['in front of', 'through', { inFront: true, wrapOffset: 4, wrapOffsetY: 0.5 }]].map(([how, wrap, more]) => [`a ${kind} ${how} the text copied by dragging`,
      paged(frame(kind, wrap, more)), () => carry(kind, 'eighth', 30, COPY), 'undo']),
    [`a ${kind} beside the text dragged twice`, paged(frame(kind, 'left')), async () => { await carry(kind, 'eighth', 30); await quiet(600); await carry(kind, 'page two next', 20); }],
  ]);

  const GESTURES = [
    ...FREE,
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
    }, 'undo'],
    ['a picture copied by dragging', [p('before ', image, ' after'), p('second line'), p('last')], async () => {
      const at = await pick(page.locator(`${BODY} img[src]`).first());
      await page.keyboard.down(COPY);
      await drag(at, await spot('second', -1));
      await page.keyboard.up(COPY);
    }],
    ['a picture dragged slowly over the lines', [p('before ', image, ' after'), p('second line'), p('third line'), p('last')], async () => {
      const at = await pick(page.locator(`${BODY} img[src]`).first());
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      for (const word of ['second', 'third', 'last']) { const s = await spot(word, -1); await page.mouse.move(s.x, s.y, { steps: 4 }); await quiet(1200); }
      await page.mouse.up();
      await quiet(250);
    }, 'undo'],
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
    // Its anchor cannot hold it that high: it moves to the paragraph above.
    ...['picture', 'text box'].map((kind) => [`a ${kind} beside the text drawn taller above its paragraph`, [p(LONG), p({ ...(kind === 'picture' ? image : box), attrs: { ...(kind === 'picture' ? image : box).attrs, wrap: 'right', wrapOffset: 8, wrapOffsetY: 0.6 } }, LONG), p('last')], async () => {
      const at = grip(kind, await page.locator(FRAMES).first().boundingBox());
      await page.mouse.click(at.x, at.y); await quiet();
      const h = await page.locator('.image-resize-n:visible').last().boundingBox();
      await drag({ x: h.x + h.width / 2, y: h.y + h.height / 2 }, { x: h.x + h.width / 2, y: h.y - 60 }, null, 300);
    }, 'undo']),
    ...['text box', 'shape'].flatMap((kind) => {
      const inline = [p('before ', frame(kind, 'inline'), ' after'), p('second line'), p('last')];
      const on = async (to) => { await drag(grip(kind, await page.locator(FRAMES).last().boundingBox()), await spot(to, -1), null, 300); };
      return [[`a ${kind} in the line dragged`, inline, () => on('second'), 'undo'], [`a ${kind} in the line dragged twice`, inline, async () => { await on('second'); await quiet(600); await on('last'); }]];
    }),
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
    // Frames by what they lie over: ranks that paint alike are one.
    const doc = plain(document.querySelector(body).editor.getJSON()), frames = [];
    const walk = (n) => { if (n.attrs?.wrap) frames.push(n); n.content?.forEach(walk); };
    walk(doc);
    [...frames].sort((a, b) => (a.attrs.zIndex ?? 0) - (b.attrs.zIndex ?? 0)).forEach((n, i) => { n.attrs.zIndex = i; });
    const zones = ['header', 'footer'].map((k) => (document.querySelector(`.hf-layer .hf-zone.hf-${k}`)?.innerHTML ?? '').replace(/<br[^>]*>| (style|class|title)="[^"]*"/g, ''));
    return JSON.stringify([doc, zones]);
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
  // Where two states part, for SHOW.
  const parted = (a, b) => { let i = 0; while (a[i] === b[i] && i < a.length) i++; return `\n   ${a.slice(Math.max(0, i - 160), i + 220)}\n   ${b.slice(Math.max(0, i - 160), i + 220)}`; };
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
        landed = true;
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
        if (kind?.includes('undo')) {
          await page.locator(BODY).focus();
          await page.keyboard.press(`${MOD}+z`);
          await quiet();
          const undone = await held();
          if (undone !== before) check(false, `${name}: one undo takes the move back${process.env.SHOW ? parted(before, undone) : ''}`);
          await page.keyboard.press(`${MOD}+Shift+z`);
          await quiet();
          if (await held() !== recorded) check(false, `${name}: redo brings it again`);
        }
        const works = plain !== before && recorded !== before;
        const listed = kind?.includes('unrecorded') ? !cards.length : cards.length > 0 && cards.every((c) => c.includes('Tester')) && (cards.length === 1 || !/^a picture.* dragged|dragged (?!twice)/.test(name));
        let rejected = recorded, accepted = recorded;
        if (cards.length) {
          await cmd('review', 'rejectAll');
          rejected = await held();
          await page.locator(BODY).focus();
          await page.keyboard.press(`${MOD}+z`);
          await quiet();
          const again = await held();
          if (again !== recorded) check(false, `${name}: undoing the reject gives the record back${process.env.SHOW ? parted(recorded, again) : ''}`);
          await cmd('review', 'acceptAll');
          accepted = await held();
        }
        const back = kind?.includes('unrecorded') || rejected === before, same = accepted === plain || (kind?.includes('flow') && landed);
        // Out between the lines the text closes up under the pointer unrecorded, so another paragraph holds it.
        check(works && landed && listed && back && same, `recorded, ${name}: ${!works ? 'DID NOTHING' : landed ? 'works' : 'LANDS ELSEWHERE'}, ${listed ? 'listed' : `NOT LISTED (${cards.length})`}, reject ${back ? 'ok' : 'WRONG'}, accept ${same ? 'ok' : 'WRONG'}`);
        if (process.env.SHOW && !(works && listed && back && same)) console.log(`${back ? '' : ` reject:${parted(before, rejected)}\n`}${same ? '' : ` accept:${parted(plain, accepted)}`}`);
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
