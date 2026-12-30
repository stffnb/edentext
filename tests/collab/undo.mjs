// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Two clients on one Yjs doc (src/lib/editor/undoYjs.ts), relayed by this script: each
// undo takes back only its own client's edits, in the text, the page layout and a header,
// and an undo while recording leaves no recorded change. Concurrent changes to different
// styles or layout fields both stay. Dev server, any engine (BROWSER).
import { MOD, checker, collectErrors, devServer, openApp, until, answerUnsaved } from '../browser.mjs';

const PORT = +(process.env.COLLAB_PORT ?? 4391);
const { check, failures } = checker();
const server = await devServer(PORT);
const { browser, page: a, pageErrors } = await openApp(PORT);
const b = await (await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' })).newPage();
collectErrors(b, pageErrors, 'B: ');
b.on('dialog', (d) => d.accept().catch(() => {}));
await answerUnsaved(b);

const open = async (page, mode) => {
  await page.goto(`http://localhost:${PORT}/?undo=${mode}`, { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('edentext-user-name', 'Client'); });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__undoYjs && document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 30_000 });
  await page.waitForTimeout(1500);
};
await open(a, 'yjs');
await open(b, 'yjs-join');
await a.waitForFunction(() => window.__yjsUndo);

// Every update leaves through __yOut; the relay hands it to the other side.
const outbox = (page) => page.evaluate(() => {
  window.__yOut = [];
  window.__yjsUndo.ydoc.on('update', (u, origin) => { if (origin !== 'relay') window.__yOut.push([...u]); });
});
const state = await a.evaluate(() => [...window.__undoYjs.Y.encodeStateAsUpdate(window.__yjsUndo.ydoc)]);
await b.evaluate((s) => {
  const { Y, attachYjsUndo } = window.__undoYjs;
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, Uint8Array.from(s), 'relay');
  window.__yjsUndo = attachYjsUndo(document.querySelector('.tiptap-host .tiptap').editor, ydoc);
  // A writes the repairs, as the client bound first does in a session.
  window.__yjsUndo.setRepairer(() => false);
}, state);
await outbox(a);
await outbox(b);
const relay = async () => {
  for (const [from, to] of [[a, b], [b, a]]) {
    const out = await from.evaluate(() => window.__yOut.splice(0));
    if (out.length) await to.evaluate((us) => { for (const u of us) window.__undoYjs.applyRemote(window.__yjsUndo.ydoc, Uint8Array.from(u), 'relay'); }, out);
  }
  await a.waitForTimeout(150);
};
const pause = async () => { await a.waitForTimeout(700); await relay(); await relay(); };
// Reads until `ok` holds, relaying between reads, as a slow runner sends and renders late;
// then checks the last read.
const settled = async (read, ok) => { let v; await until(async () => ok(v = await read()) || (await relay(), false)); return v; };
const verify = async (read, ok, msg) => { const v = await settled(read, ok); check(ok(v), msg(v)); return v; };
const view = (page) => page.evaluate(() => ({
  text: document.querySelector('.tiptap-host .tiptap').editor.state.doc.textContent,
  width: Math.round(document.querySelector('.page, .pm-page, .paper')?.getBoundingClientRect().width ?? 0),
  header: document.querySelector('.hf-header')?.textContent ?? '',
  marks: (() => {
    let n = 0;
    document.querySelector('.tiptap-host .tiptap').editor.state.doc.descendants((node) => {
      if (node.marks.some((m) => m.type.name === 'insertion' || m.type.name === 'deletion')) n++;
    });
    return n;
  })(),
}));
const both = async () => [await view(a), await view(b)];
const body = (page) => page.locator('.tiptap-host .tiptap').first();
const undo = async (page) => { await body(page).click(); await page.keyboard.press(`${MOD}+z`); await pause(); };
const redo = async (page) => { await body(page).click(); await page.keyboard.press(`${MOD}+Shift+z`); await pause(); };
// The style sheet through the app's own store module, which the dev server shares.
const SHEET = '/src/lib/styles/sheet.svelte.ts';
const sheet = (page) => page.evaluate(async (url) => {
  const s = (await import(url)).styleSheet();
  return { json: JSON.stringify(s), h1: s.paragraph['Heading 1'].text.fontSizePt, quote: s.paragraph.Quotations.para.spaceAfter, names: Object.keys(s.paragraph) };
}, SHEET);
const putStyle = (page, name, text, para) => page.evaluate(async ([url, n, t, p]) => {
  const m = await import(url);
  const st = m.styleSheet().paragraph[n] ?? { name: n, parent: 'Standard', next: null, para: {}, text: {} };
  m.putStyle({ ...st, text: { ...st.text, ...t }, para: { ...st.para, ...p } });
}, [SHEET, name, text, para]);
const dropStyle = (page, name) => page.evaluate(async ([url, n]) => (await import(url)).deleteStyle(n), [SHEET, name]);
const margin = (page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--user-margin-left').trim());
const paras = (page) => page.evaluate(() => {
  const out = [];
  document.querySelector('.tiptap-host .tiptap').editor.state.doc.forEach((p) => out.push(p.textContent));
  return out;
});
// Which paragraph (from 1) holds the image, how many there are, and the text.
const pictures = (page) => page.evaluate(() => {
  const doc = document.querySelector('.tiptap-host .tiptap').editor.state.doc;
  let at = 0, count = 0;
  doc.forEach((p, _o, i) => p.descendants((n) => { if (n.type.name === 'image') { count++; at = i + 1; } }));
  return { at, count, text: doc.textContent.slice(0, 12) };
});
const ENGINE = process.env.BROWSER ?? 'chromium';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

try {
  await body(a).click();
  await a.keyboard.press(`${MOD}+End`);
  await a.keyboard.type('Alpha');
  await pause();
  await body(b).click();
  await b.keyboard.press(`${MOD}+End`);
  await b.keyboard.type(' Beta');
  await pause();
  let [va, vb] = await verify(both, ([va, vb]) => va.text === 'Alpha Beta' && vb.text === va.text, ([va, vb]) => `both type into one paragraph (${va.text} | ${vb.text})`);

  const portrait = va.width;
  await a.click('[data-tab="layout"]');
  await a.click('[data-cmd="orientation"]');
  await a.click('[data-cmd="orientation-landscape"]');
  await a.waitForTimeout(900);
  const zone = a.locator('.hf-zone.hf-header').first();
  await zone.dblclick({ timeout: 5000 }).catch(() => zone.dispatchEvent('dblclick'));
  await a.waitForSelector('.hf-active .tiptap');
  await a.keyboard.type('Head');
  await a.keyboard.press('Escape');
  await pause();
  const json = (v) => JSON.stringify(v);
  await verify(both, ([va, vb]) => vb.width === va.width && va.width !== portrait && vb.header === 'Head', (v) => `layout and header reach the other client (${json(v)})`);

  await undo(b);
  await verify(both, ([va, vb]) => va.text === 'Alpha' && vb.text === 'Alpha' && vb.width === va.width && va.width !== portrait && vb.header === 'Head',
    (v) => `B's undo takes back only B's typing (${json(v)})`);

  await undo(a);
  await verify(both, ([va, vb]) => va.header === '' && vb.header === '' && va.width !== portrait, (v) => `A's first undo takes back A's header (${json(v)})`);
  await undo(a);
  await verify(both, ([va, vb]) => va.width === portrait && vb.width === portrait && vb.text === 'Alpha', (v) => `A's next undo takes back A's layout on both (${json(v)})`);
  await undo(a);
  await verify(both, ([va, vb]) => va.text === '' && vb.text === '', (v) => `A's last undo takes back A's typing (${json(v)})`);

  await body(b).click();
  await b.keyboard.press(`${MOD}+Shift+c`);
  await b.waitForTimeout(300);
  await until(() => b.evaluate(async (url) => (await import(url)).recordChanges(), '/src/lib/storage/trackChanges.svelte.ts'));
  await b.keyboard.type('Recorded');
  await pause();
  const recorded = (await settled(() => view(a), (v) => v.marks > 0)).marks;
  await undo(b);
  await verify(both, ([va, vb]) => recorded > 0 && va.marks === 0 && vb.marks === 0 && va.text === '' && vb.text === '', (v) => `an undo while recording leaves no change (${recorded} marked before, ${json(v)})`);

  // The paragraph dialog's OK over two tabs, B still recording: one undo takes it all back.
  const para = (page) => page.evaluate(() => { const n = document.querySelector('.tiptap-host .tiptap').editor.state.doc.firstChild; return [n.type.name, n.attrs.spaceBefore, n.attrs.keepLines].join(' '); });
  const wasPara = await para(b);
  await b.evaluate(() => window.dispatchEvent(new Event('odf-open-paragraph-dialog')));
  const dialog = b.locator('dialog[aria-label="Paragraph"]');
  await dialog.locator('select').nth(2).selectOption('2');
  await dialog.locator('.grid').first().locator('input[type="text"]').nth(3).fill('7');
  await dialog.getByRole('tab').nth(1).click();
  await dialog.locator('.flow [type=checkbox]').nth(2).click();
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  await pause();
  const bothParas = async () => [await para(a), await para(b)];
  await verify(bothParas, (v) => v.every((x) => x === 'heading 7 true'), (v) => `the paragraph dialog's OK reaches both (${json(v)})`);
  await undo(b);
  await verify(bothParas, (v) => v.every((x) => x === wasPara), (v) => `one undo takes the whole dialog back (${json(v)})`);

  // The same for the Character and the Table Properties dialog, on a text and a table B put in.
  const docs = async () => (await Promise.all([a, b].map((p) => p.evaluate(() => JSON.stringify(document.querySelector('.tiptap-host .tiptap').editor.getJSON().content)))));
  await b.evaluate(() => { const ed = document.querySelector('.tiptap-host .tiptap').editor; ed.chain().focus().insertContent('Words').insertTable({ rows: 2, cols: 2 }).run(); });
  await pause();
  const put = (await docs())[1];
  const cases = [
    ['Character', 'odf-open-character-dialog', () => b.evaluate(() => { const ed = document.querySelector('.tiptap-host .tiptap').editor; let r; ed.state.doc.descendants((n, p) => { if (n.isText && n.text === 'Words') r = p; }); ed.commands.setTextSelection({ from: r, to: r + 5 }); }),
      async (d) => { await d.locator('.checks').first().locator('[type=checkbox]').first().click(); await d.getByRole('tab').nth(1).click(); await d.locator('.grid').nth(1).locator('input[type=number]').nth(1).fill('3'); }, /"bold"/, /"letterSpacing":/],
    ['Table Properties', 'odf-open-table-properties', () => b.locator('.tiptap-host .tiptap table td, .tiptap-host .tiptap table th').first().click(),
      async (d) => { await d.locator('.grid').first().locator('input[type=text]').first().fill('9'); await d.locator('[data-tab="row"]').click(); await d.locator('.grid').nth(1).locator('[type=checkbox]').first().click(); }, /"marginRight":[1-9]/, /"cantSplit":true/],
  ];
  for (const [name, event, select, change, one, two] of cases) {
    await select();
    await b.waitForTimeout(100);
    // The clicked cell is empty and recorded: its mark must not swallow the caret.
    if (name === 'Table Properties') check(await b.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.isActive('table')), 'a click into an empty recorded cell puts the caret there');
    await b.evaluate((e) => window.dispatchEvent(new Event(e)), event);
    const d = b.locator(`dialog[aria-label="${name}"]`);
    await change(d);
    await d.getByRole('button', { name: 'OK', exact: true }).click();
    await pause();
    await verify(docs, (v) => v.every((x) => one.test(x) && two.test(x)), () => `the ${name} dialog's OK reaches both`);
    await undo(b);
    await verify(docs, (v) => v.every((x) => x === put), () => `one undo takes the whole ${name} dialog back`);
  }
  // Page decoration stands beside the text: colour, border and watermark in one OK.
  const decors = () => Promise.all([a, b].map((p) => p.evaluate(async (url) => JSON.stringify((await import(url)).layoutValues().pageDecor), '/src/lib/storage/pageLayout.svelte.ts')));
  const plainDecor = await decors();
  await b.click('[data-tab="layout"]');
  await b.click('[data-cmd="pageDecor"]');
  const decor = b.locator('dialog[aria-label="Page decoration"]');
  for (const i of [0, 1]) await decor.locator('[type=checkbox]').nth(i).click();
  await decor.locator('input[type=text]').first().fill('DRAFT');
  await decor.getByRole('button', { name: 'OK', exact: true }).click();
  await pause();
  await verify(decors, (v) => v.every((x) => /"background":"#FFFFCC","border":\{.*"DRAFT"/.test(x)), (v) => `the page decoration dialog's OK reaches both (${json(v)})`);
  await undo(b);
  await verify(decors, (v) => v.every((x, i) => x === plainDecor[i]), (v) => `one undo takes the whole page decoration back (${json(v)})`);
  await undo(b);
  await pause();

  // A and B change different styles before either hears of the other's.
  await putStyle(a, 'Heading 1', { fontSizePt: 30 }, {});
  await putStyle(b, 'Quotations', {}, { spaceAfter: 20 });
  await pause();
  const sheets = async () => [await sheet(a), await sheet(b)];
  await verify(sheets, ([sa, sb]) => sa.h1 === 30 && sa.quote === 20 && sa.json === sb.json, ([sa, sb]) => `concurrent changes to two styles both stay (${sa.h1}/${sa.quote} | ${sb.h1}/${sb.quote}, same ${sa.json === sb.json})`);
  await undo(a);
  await verify(sheets, ([sa, sb]) => sa.h1 === 18 && sb.h1 === 18 && sa.quote === 20 && sb.quote === 20, ([sa, sb]) => `A's undo takes back only A's style (${sa.h1}/${sa.quote} | ${sb.h1}/${sb.quote})`);
  await redo(a);
  await verify(sheets, ([sa, sb]) => sa.h1 === 30 && sb.h1 === 30 && sb.quote === 20, ([sa, sb]) => `A's redo brings it back on both (${sa.h1} | ${sb.h1})`);

  await putStyle(b, 'Gone', { bold: true }, {});
  await pause();
  await putStyle(a, 'Collab/A', { italic: true }, {});
  await dropStyle(b, 'Gone');
  await pause();
  await verify(sheets, ([sa, sb]) => sa.names.includes('Collab/A') && !sa.names.includes('Gone') && sa.json === sb.json,
    ([sa, sb]) => `a style added and another deleted at once both take effect (${sa.names.slice(-3)} | ${sb.names.slice(-3)})`);

  const wide = await margin(a);
  await a.click('[data-tab="layout"]');
  await a.click('[data-cmd="margins"]');
  await a.click('[data-cmd="margins-narrow"]');
  await b.click('[data-tab="layout"]');
  await b.click('[data-cmd="orientation"]');
  await b.click('[data-cmd="orientation-landscape"]');
  await pause();
  // The views and both margins at once.
  const laid = async () => [...await both(), await margin(a), await margin(b)];
  const [, , ma] = await verify(laid, ([va, vb, ma, mb]) => ma === mb && ma !== wide && va.width === vb.width && va.width !== portrait,
    ([va, vb, ma, mb]) => `margins and orientation set at once both stay (${ma} ${va.width}px | ${mb} ${vb.width}px)`);

  // A sets the margins, B the orientation 100 ms later: exchanged once both are in the map,
  // and again with A's arriving while B's still gathers. Both stay; each undo takes its own.
  const pick = async (page, menu, item) => { await page.click('[data-tab="layout"]'); await page.click(`[data-cmd="${menu}"]`); await page.click(`[data-cmd="${item}"]`); };
  const narrow = ma;
  const early = async () => {
    await a.waitForFunction(() => window.__yOut.length > 0, null, { polling: 20, timeout: 3000 });
    const gathering = await b.evaluate(() => window.__yOut.length === 0);
    await relay();
    return gathering;
  };
  for (const crossing of [false, true]) {
    await pick(a, 'margins', 'margins-wide');
    await a.waitForTimeout(100);
    await pick(b, 'orientation', 'orientation-portrait');
    const gathering = crossing ? await early() : null;
    await pause();
    await verify(laid, ([va, vb, m1, m2]) => m1 === m2 && m1 !== narrow && va.width === portrait && vb.width === portrait,
      ([va, vb, m1, m2]) => `margins and orientation 100 ms apart both stay${crossing ? `, A's arriving while B's gathers (${gathering})` : ''} (${m1} ${va.width}px | ${m2} ${vb.width}px)`);
    await undo(a);
    await verify(laid, ([va, vb, m1, m2]) => m1 === narrow && m2 === narrow && va.width === portrait && vb.width === portrait,
      ([va, vb, m1, m2]) => `A's undo takes back only the margins (${m1} ${va.width}px | ${m2} ${vb.width}px)`);
    await undo(b);
    await verify(both, ([va, vb]) => va.width !== portrait && vb.width === va.width, ([va, vb]) => `B's undo takes back its orientation (${va.width}px | ${vb.width}px)`);
  }
  await putStyle(a, 'Heading 1', { fontSizePt: 24 }, {});
  await a.waitForTimeout(100);
  await putStyle(b, 'Quotations', {}, { spaceAfter: 10 });
  const gathering = await early();
  await pause();
  await verify(sheets, ([sa, sb]) => sa.h1 === 24 && sa.quote === 10 && sa.json === sb.json, ([sa, sb]) => `two styles 100 ms apart both stay, A's arriving while B's gathers (${gathering}) (${sa.h1}/${sa.quote} | ${sb.h1}/${sb.quote})`);
  await undo(a);
  await verify(sheets, ([sa, sb]) => sa.h1 === 30 && sb.h1 === 30 && sa.quote === 10 && sb.quote === 10, ([sa, sb]) => `A's undo takes back only its style (${sa.h1}/${sa.quote} | ${sb.h1}/${sb.quote})`);
  // Quiet window: nothing may leave in it.
  await a.waitForTimeout(1500);
  const idle = [await a.evaluate(() => window.__yOut.length), await b.evaluate(() => window.__yOut.length)];
  check(idle[0] === 0 && idle[1] === 0, `after it the session sends nothing while idle (${idle})`);

  // An IME composition on A while B's typing arrives: one word, one undo step. Only
  // Chromium has a real IME to drive (CDP); synthetic events would take another path.
  if (ENGINE === 'chromium') {
    await a.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent('<p>One</p><p>Two</p>'));
    await pause();
    await a.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.focus(4));
    const ime = await a.context().newCDPSession(a);
    for (const s of ['に', 'にほ', 'にほん']) {
      await ime.send('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length });
      await a.waitForTimeout(120);
    }
    await body(b).click();
    await b.keyboard.press(`${MOD}+End`);
    await b.keyboard.type(' x');
    await b.waitForTimeout(100);
    await relay();
    await ime.send('Input.imeSetComposition', { text: 'にほんご', selectionStart: 4, selectionEnd: 4 });
    await ime.send('Input.insertText', { text: '日本語' });
    await pause();
    const texts = async () => [(await paras(a)).join('|'), (await paras(b)).join('|')];
    await verify(texts, ([pa, pb]) => pa === 'One日本語|Two x' && pb === pa, ([pa, pb]) => `a composition while the other types ends as one word on both (${pa} | ${pb})`);
    await undo(a);
    await verify(texts, ([pa, pb]) => pa === 'One|Two x' && pb === pa, ([pa, pb]) => `one undo takes back the composed word (${pa} | ${pb})`);
  } else console.log(`- IME composition: not driven in ${ENGINE}`);

  // Typing at once in one paragraph or one table, letter by letter: steps as typed alone, a
  // run each and a new one elsewhere, none taking the other's. The pause rule is off here,
  // as a loaded runner puts pauses between the letters.
  {
    const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const row = { type: 'table', content: [{ type: 'tableRow', content: ['One two six end', 'Far'].map((t) => ({ type: 'tableCell', content: [para(t)] })) }] };
    const text = async () => [(await view(a)).text, (await view(b)).text];
    const caretAfter = (page, word) => page.evaluate((w) => {
      const ed = document.querySelector('.tiptap-host .tiptap').editor;
      let at = null;
      ed.state.doc.descendants((n, p) => { if (at === null && n.isText && n.text.includes(w)) at = p + n.text.indexOf(w) + w.length; return at === null; });
      ed.chain().focus().setTextSelection(at).run();
    }, word);
    const setTimeouts = (ms) => Promise.all([a, b].map((p) => p.evaluate((t) => { const um = window.__yjsUndo.undoManager; um.clear(); um.captureTimeout = t; }, ms)));
    const BACK = Array(3).fill('Backspace');
    for (const [label, content, other] of [
      ['alone', [para('One two six end'), para('Far')], null],
      ['the other ahead in the paragraph', [para('One two six end'), para('Far')], 'One'],
      ['the other behind in the paragraph', [para('One two six end'), para('Far')], 'end'],
      ['the other in another cell of the table', [row, para('End')], 'Far'],
    ]) {
      await a.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: d }), content);
      await pause(); await pause();
      const start = (await view(a)).text;
      await setTimeouts(60_000);
      if (other) await caretAfter(b, other);
      const theirs = [...'uvwxyzuvwxyz'];
      const put = (t, done) => (other ? t.replace(other, other + theirs.slice(0, done).join('')) : t);
      const want = [start];
      let sent = 0;
      for (const [after, keys, was, becomes] of [['two', [...'abc'], 'two', 'twoabc'], ['six', [...'def'], 'six', 'sixdef'], ['twoabc', BACK, 'twoabc', 'two']]) {
        // Beside the other's letters the marker word still ends where A types.
        await caretAfter(a, after);
        for (const k of keys) {
          await a.keyboard.press(k);
          await relay();
          if (other) { await b.keyboard.press(theirs[sent++]); await relay(); }
        }
        want.push(want.at(-1).replace(was, becomes));
      }
      const depths = await Promise.all([a, b].map((p) => p.evaluate(() => window.__yjsUndo.undoManager.undoStack.length)));
      const read = [];
      const same = (t) => (v) => v.every((s) => s === put(t, sent));
      read.push((await settled(text, same(want[3])))[0]);
      for (const t of [want[2], want[1], want[0]]) { await undo(a); read.push((await settled(text, same(t)))[0]); }
      for (const t of want.slice(1)) { await redo(a); read.push((await settled(text, same(t)))[0]); }
      const expected = [3, 2, 1, 0, 1, 2, 3].map((i) => put(want[i], sent));
      check(depths[0] === 3 && depths[1] === (other ? 1 : 0) && json(read) === json(expected),
        `typing letter by letter, ${label}: a step per run, each undo and redo A's alone (steps ${depths}, ${json(read)})`);
      await setTimeouts(500);
    }

    // Both at once in one block, letter by letter: whatever the block is and whatever the other
    // does ahead, each caret stays behind its own last letter and a word stays one undo step.
    const L = 'Left mid right end.';
    const note = (kind) => [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }, { type: 'noteRef', attrs: { id: 'n1', kind, text: '1' } }] },
      { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind, text: '1' }, content: [{ type: 'text', text: L }] }] }];
    const cell = [{ type: 'table', content: [{ type: 'tableRow', content: [L, 'Far'].map((t) => ({ type: 'tableCell', content: [para(t)] })) }] }, para('End')];
    const list = [{ type: 'bulletList', content: [L, 'Far'].map((t) => ({ type: 'listItem', content: [para(t)] })) }, para('End')];
    const centred = [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [{ type: 'text', text: L }] }, para('End')];
    const blocks = (page) => page.evaluate(() => {
      const { doc, selection: { $anchor, $head } } = document.querySelector('.tiptap-host .tiptap').editor.state;
      const out = [];
      doc.descendants((n) => { if (n.isTextblock) out.push(n.textContent); });
      const before = ($p) => $p.parent.textBetween(0, $p.parentOffset);
      return { text: out.join('|'), anchor: before($anchor), head: before($head) };
    });
    const typed = [...'crocodile'], ENTER = ['', '', 'Enter', ...'xyz'];
    for (const [label, content, theirs, becomes, from = 'Left'] of [
      ['the other ahead in a centred paragraph', centred, typed, 'Leftcrocodile mid right'],
      ['the other ahead in a footnote', note('footnote'), typed, 'Leftcrocodile mid right'],
      ['the other ahead in an endnote', note('endnote'), typed, 'Leftcrocodile mid right'],
      ['the other pressing Enter ahead in a paragraph', [para(L), para('End')], ENTER, 'Left|xyz mid right'],
      ['the other pressing Enter ahead in a cell', cell, ENTER, 'Left|xyz mid right'],
      ['the other pressing Enter ahead in a list item', list, ENTER, 'Left|xyz mid right'],
      ['the other pressing Enter ahead in a footnote', note('footnote'), ENTER, 'Left|xyz mid right'],
      ['the other pressing Enter where A typed', [para(L), para('End')], ['', '', 'Enter'], 'Left mid right|^', 'right'],
      ['the other pasting three paragraphs ahead', [para(L), para('End')], ['', '', 'PASTE'], 'Leftone|two|three mid right'],
    ]) {
      await a.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: d }), [para('####')]);
      await pause();
      await a.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: d }), content);
      await pause(); await pause();
      const start = (await blocks(a)).text;
      await setTimeouts(60_000);
      await caretAfter(a, 'right');
      await caretAfter(b, from);
      const ours = [...'elephants'];
      for (let i = 0; i < 9; i++) {
        await a.keyboard.press(ours[i]);
        await relay();
        if (theirs[i] === 'PASTE') await b.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.view.pasteHTML('<p>one</p><p>two</p><p>three</p>'));
        else if (theirs[i]) await b.keyboard.press(theirs[i]);
        await relay();
      }
      const last = theirs.length > 1 && theirs.at(-1).length === 1 ? theirs.filter((k) => k.length === 1).join('') : '';
      const marked = start.replace('Left mid right', becomes.includes('^') ? becomes : `${becomes}^`), without = marked.replace('^', ''), whole = marked.replace('^', 'elephants');
      const read = async () => [await blocks(a), await blocks(b)];
      const v = await settled(read, (r) => r.every((x) => x.text === whole));
      const steps = await a.evaluate(() => window.__yjsUndo.undoManager.undoStack.length);
      check(v.every((x) => x.text === whole) && v[0].head.endsWith('elephants') && v[1].head.endsWith(last) && steps === 1,
        `typing at once, ${label}: both words whole, each caret behind its own (${steps} steps, ${json(v)})`);
      await undo(a);
      await verify(read, (r) => r.every((x) => x.text === without), (r) => `and A's undo takes its word alone (${json(r.map((x) => x.text))})`);
      await setTimeouts(500);
    }

    // A selection holds the same text while the other splits the paragraph ahead of it.
    await a.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: d }), [para('One two six end')]);
    await pause(); await pause();
    await caretAfter(a, 'two');
    for (let i = 0; i < 4; i++) await a.keyboard.press('Shift+ArrowRight');
    // The browser tells the editor of a moved selection a little later.
    await until(async () => (await blocks(a)).head.endsWith(' six'));
    await caretAfter(b, 'One');
    await b.keyboard.press('Enter');
    await verify(() => blocks(a), (r) => r.text === 'One| two six end' && r.anchor === ' two' && r.head === ' two six', (r) => `a selection stays on its text over the other's Enter ahead (${json(r)})`);
  }

  // An image dragged right after typing beside it is a step of its own (closeGroup), and
  // its moves are one step together.
  await a.evaluate((src) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'image', attrs: { src, width: 120, height: 60, wrap: 'right' } }, { type: 'text', text: 'One with its picture' }] },
    ...Array.from({ length: 8 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `line ${i} ${'word '.repeat(30)}` }] })),
  ] }), PNG);
  await pause();
  await a.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.focus(2));
  await a.keyboard.type('Go ');
  const box = await a.locator('.tiptap-host .tiptap .image-node').first().boundingBox();
  await a.mouse.move(box.x + 60, box.y + 30);
  await a.mouse.down();
  await a.mouse.move(box.x - 200, box.y + 300, { steps: 12 });
  await a.mouse.up();
  await pause();
  const pics = async () => [await pictures(a), await pictures(b)];
  await verify(pics, ([ia, ib]) => ia.at > 1 && ia.count === 1 && json(ia) === json(ib), ([ia, ib]) => `a dragged image reaches the other client (${json(ia)} | ${json(ib)})`);
  await undo(a);
  await verify(pics, ([ia, ib]) => ia.at === 1 && ia.count === 1 && ia.text.startsWith('Go One') && json(ia) === json(ib),
    ([ia, ib]) => `one undo puts the image back and keeps the typing before it (${json(ia)} | ${json(ib)})`);

  // A layout field the map does not hold (state from before the field existed) stays as
  // each client has it, and the fields beside it still arrive.
  const LAYOUT = '/src/lib/storage/pageLayout.svelte.ts';
  const frames = (page) => page.evaluate(async (url) => JSON.stringify((await import(url)).layout.hfFrames), LAYOUT);
  const framed = { frames: { header: { border: { top: null, right: null, bottom: '1pt solid #000000', left: null }, padding: { top: 0, right: 0, bottom: 0.1, left: 0 }, gap: 0.5 } }, framesFirst: null };
  await a.evaluate(async ([url, f]) => { (await import(url)).layout.hfFrames = f; }, [LAYOUT, framed]);
  await pause();
  const shared = await settled(() => frames(b), (f) => f === JSON.stringify(framed));
  await a.evaluate(() => window.__yjsUndo.ydoc.getMap('state').delete('layout/hfFrames'));
  await pause();
  await pick(a, 'margins', 'margins-wide');
  await pause();
  await verify(async () => [await frames(a), await frames(b), await margin(a), await margin(b)], ([fa, fb, wa, wb]) => shared === JSON.stringify(framed) && fa === shared && fb === shared && wa === wb,
    ([, fb, wa, wb]) => `a layout field missing from the shared state keeps its value (${fb}; margins ${wa} | ${wb})`);

  // Undo and redo leave the page where it is when they put back only a side store (a header
  // typed in pages below A's caret, B typing meanwhile; the page setup from the ribbon), and
  // show an undone body edit out of view, as the history does.
  const lorem = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ';
  await a.evaluate((l) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content:
    Array.from({ length: 40 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `P${i} ${l.repeat(3)}` }] })) }), lorem);
  await pause();
  const caretTo = (page, pos) => page.evaluate((pos) => { const ed = document.querySelector('.tiptap-host .tiptap').editor; ed.commands.focus(); ed.commands.setTextSelection(pos); }, pos);
  // Scrolls A to the third page's header, 200 px below the top; reads where A stands.
  const away = () => a.evaluate(() => {
    const sc = document.querySelector('.tiptap-host .tiptap').closest('.editor');
    sc.scrollTop += document.querySelectorAll('.hf-zone.hf-header')[2].getBoundingClientRect().top - sc.getBoundingClientRect().top - 200;
  });
  const spot = () => a.evaluate(() => ({
    top: Math.round(document.querySelector('.tiptap-host .tiptap').closest('.editor').scrollTop),
    zone: document.querySelector('.hf-active')?.textContent ?? null,
  }));
  const stays = (s, t) => Math.abs(s.top - t.top) < 5;
  await a.bringToFront();
  await caretTo(a, 3);
  await away();
  await a.waitForTimeout(300);
  await a.locator('.hf-zone.hf-header').nth(2).dblclick();
  await a.waitForSelector('.hf-active .tiptap');
  await a.keyboard.type('Far');
  await a.waitForTimeout(800);
  await pause();
  await b.bringToFront();
  await caretTo(b, 5);
  await b.keyboard.type('bb');
  await pause();
  await a.bringToFront();
  const at = await spot();
  // A loaded runner can put a pause between the letters, which ends a step: as many undos
  // as the word took steps, at most one a letter, and as many redos.
  let undone = at, steps = 0;
  while (undone.zone !== '' && steps < 3) {
    await a.keyboard.press(`${MOD}+z`);
    await pause();
    undone = await spot();
    steps++;
  }
  let redone = undone;
  for (let i = 0; i < steps; i++) {
    await a.keyboard.press(`${MOD}+Shift+z`);
    await pause();
    redone = await spot();
  }
  const hb = await settled(() => view(b), (v) => v.header === 'Far');
  check(at.zone === 'Far' && undone.zone === '' && redone.zone === 'Far' && stays(undone, at) && stays(redone, at) && hb.text.includes('bb'),
    `undo and redo in a header far below the caret keep the page and the zone open (${json([at, undone, redone])}, B: ${hb.header})`);
  await a.keyboard.press('Escape');
  // The page setup from the ribbon, its undo and redo: on both sides the text being read (P22,
  // the first line in view, the caret pages above) stays where it is on screen.
  const marker = (page, put) => page.evaluate((put) => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let at = null;
    ed.state.doc.descendants((p, off) => { if (at === null && p.isTextblock && p.textContent.startsWith('P22 ')) at = off + 1; return at === null; });
    const sc = ed.view.dom.closest('.editor');
    const bar = sc.querySelector(':scope > [data-sticky-top]');
    if (put !== null) sc.scrollTop += ed.view.coordsAtPos(at).top - (bar ? bar.getBoundingClientRect().bottom : sc.getBoundingClientRect().top) - put;
    return Math.round(ed.view.coordsAtPos(at).top - sc.getBoundingClientRect().top);
  }, put);
  const reading = async (page) => { await page.bringToFront(); await page.waitForTimeout(600); return marker(page, null); };
  for (const page of [b, a]) {
    await page.bringToFront();
    await caretTo(page, 3);
    await page.waitForTimeout(300);
    await marker(page, 4);
    await page.waitForTimeout(300);
  }
  const placed = [await reading(a), await reading(b)];
  await pick(a, 'margins', 'margins-narrow');
  await pause();
  const narrowed = [await reading(a), await reading(b)];
  // The focus is on the ribbon: the key reaches the body through the window's handler.
  await a.keyboard.press(`${MOD}+z`);
  await pause();
  const back = [await reading(a), await reading(b)];
  await a.keyboard.press(`${MOD}+Shift+z`);
  await pause();
  const again = [await reading(a), await reading(b)];
  const steady = [narrowed, back, again].every((s) => s.every((y, i) => Math.abs(y - placed[i]) <= 3));
  check(steady, `the page setup, its undo and redo keep the text being read in place on both sides (A | B: ${json([placed, narrowed, back, again])})`);
  await a.keyboard.press(`${MOD}+z`);
  await pause();
  // Columns are layout as page setup is: their undo and redo keep the view too. A section
  // on page 1, which the columns flow leaves whole, its count changed with A's caret in it.
  const inP = (page, n, off) => page.evaluate(([n, off]) => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let at = null;
    ed.state.doc.descendants((p, pos) => { if (at === null && p.isTextblock && p.textContent.startsWith(`P${n} `)) at = pos + off; return at === null; });
    return at;
  }, [n, off]);
  await a.evaluate(([from, to]) => document.querySelector('.tiptap-host .tiptap').editor.chain().setTextSelection({ from, to }).setColumns(2).run(),
    [await inP(a, 1, 2), await inP(a, 3, 2)]);
  await pause();
  await caretTo(a, await inP(a, 2, 3));
  for (const page of [b, a]) {
    await page.bringToFront();
    await marker(page, 4);
    await page.waitForTimeout(300);
  }
  const placedCols = [await reading(a), await reading(b)];
  await pick(a, 'columns', 'columns-3');
  await pause();
  const cols = [await reading(a), await reading(b)];
  await a.keyboard.press(`${MOD}+z`);
  await pause();
  const colsBack = [await reading(a), await reading(b)];
  await a.keyboard.press(`${MOD}+Shift+z`);
  await pause();
  const colsAgain = [await reading(a), await reading(b)];
  check([cols, colsBack, colsAgain].every((s) => s.every((y, i) => Math.abs(y - placedCols[i]) <= 3)),
    `a section's column count, its undo and redo keep the text being read in place on both sides (A | B: ${json([placedCols, cols, colsBack, colsAgain])})`);
  // Another client's edits above A's view, and one inside the block A reads at the top:
  // A's text stays where it is on screen.
  const remote = async (label, edit) => {
    const was = await reading(a);
    await b.evaluate(edit);
    await pause();
    const now = await reading(a);
    check(Math.abs(now - was) <= 3, `${label} keeps A's text being read in place (${was} → ${now})`);
  };
  await remote('paragraphs B inserts above', () => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    ed.commands.insertContentAt(1, '<p>Remote one</p><p>Remote two</p><p>Remote three</p>');
  });
  await remote('paragraphs B deletes above', () => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    const at = [];
    ed.state.doc.forEach((p, off) => { if (/^Remote/.test(p.textContent)) at.push([off, off + p.nodeSize]); });
    ed.commands.deleteRange({ from: at[0][0], to: at[at.length - 1][1] });
  });
  await remote('text B types into the block A reads', () => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let at = null;
    ed.state.doc.forEach((p, off) => { if (at === null && p.textContent.startsWith('P22 ')) at = off + 5; });
    ed.commands.insertContentAt(at, 'remote words ');
  });
  await remote('B splitting the paragraph above the one A reads', () => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let at = null;
    ed.state.doc.forEach((p, off) => { if (at === null && p.textContent.startsWith('P21 ')) at = off + 10; });
    ed.chain().setTextSelection(at).splitBlock().run();
  });
  await caretTo(a, 3);
  await a.keyboard.type('xx');
  // After the pass the typing set going, which shows the caret again.
  await a.waitForTimeout(1200);
  await away();
  await a.waitForTimeout(300);
  const typed = await spot();
  await a.keyboard.press(`${MOD}+z`);
  await pause();
  const shown = await spot();
  check(shown.top < typed.top - 1000, `undoing typing out of view goes to it (${typed.top} → ${shown.top})`);

  // Columns over the whole document, over pages: the flow splits the section and its
  // paragraphs outside the history. A's undo and redo, B typing in a part the flow made,
  // give back the text exactly, B's words kept; B's undo then takes only them.
  const shape = (page) => page.evaluate(() => {
    const doc = document.querySelector('.tiptap-host .tiptap').editor.state.doc;
    let parts = 0, blocks = 0;
    doc.forEach((n) => { if (n.type.name === 'columns') parts++; });
    doc.descendants((n) => { if (n.isTextblock && n.content.size) blocks++; });
    return { text: doc.textContent, parts, blocks };
  });
  const shapes = async () => [await shape(a), await shape(b)];
  await a.evaluate((l) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content:
    Array.from({ length: 50 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `C${i} ${l.repeat(2)}` }] })) }), lorem);
  await pause();
  await a.evaluate(() => window.__yjsUndo.undoManager.clear());
  // Paragraph by paragraph: B's earlier Enter copied text that the new document keeps in part.
  const whole = (page) => page.evaluate((l) => {
    const out = [];
    document.querySelector('.tiptap-host .tiptap').editor.state.doc.forEach((n) => { if (n.content.size) out.push(n.textContent); });
    return out.length === 50 && out.every((t, i) => t === `C${i} ${l.repeat(2)}`);
  }, lorem);
  await verify(async () => [await whole(a), await whole(b)], (v) => v.every(Boolean), (v) => `a new document reads alike on both sides, each paragraph whole (${json(v)})`);
  const [plain] = await shapes();
  await a.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.chain().focus().setTextSelection(3).setColumns(2).run());
  await pause();
  const flowed = await verify(shapes, ([x, y]) => x.parts >= 3 && y.parts === x.parts && y.text === x.text && x.text === plain.text,
    (v) => `columns over the whole document flow over pages on both sides (${json(v.map((s) => s.parts))})`);
  await b.evaluate(() => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let k = 0, at = null;
    ed.state.doc.forEach((n, off) => { if (n.type.name === 'columns' && ++k === 3) at = off + 2 + 4; });
    ed.chain().focus().setTextSelection(at).insertContent('Bword ').run();
  });
  await pause();
  const withB = (s) => s.text.replace('Bword ', '') === plain.text && s.text.split('Bword').length === 2;
  const unflowed = (v) => v.every((s) => s.parts === 0 && s.blocks === plain.blocks && withB(s)) && v[0].text === v[1].text;
  await undo(a);
  await verify(shapes, unflowed, (v) => `A's undo of whole-document columns gives the text back once, B's word kept (${json(v.map((s) => [s.parts, s.blocks, s.text.length]))} of ${plain.blocks} blocks, ${plain.text.length + 6} chars)`);
  await redo(a);
  await verify(shapes, (v) => v.every((s) => s.parts >= flowed[0].parts - 1 && withB(s)) && v[0].text === v[1].text,
    (v) => `A's redo puts the columns back over the same text (${json(v.map((s) => [s.parts, s.text.length]))})`);
  await undo(a);
  await verify(shapes, unflowed, (v) => `A's second undo gives the text back once (${json(v.map((s) => [s.parts, s.blocks, s.text.length]))})`);
  await undo(b);
  await verify(shapes, (v) => v.every((s) => s.text === plain.text && s.parts === 0), (v) => `B's undo takes only B's word (${json(v.map((s) => s.text.length))} of ${plain.text.length})`);

  // Typing that the flow splits anew, by A (its own flow joins the step) and by B (A's flow
  // reaches B as another's rewrite), and a deletion in a paragraph's split-off part: every
  // undo and redo, in any order, gives the text back exactly.
  const typeInPart = (page, text, k0) => page.evaluate(([text, k0]) => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let k = 0, at = null;
    ed.state.doc.forEach((n, off) => { if (n.type.name === 'columns' && ++k === k0) at = off + 2 + 4; });
    ed.chain().focus().setTextSelection(at).insertContent(text).run();
  }, [text, k0]);
  // Where each part starts: the flow moved text across parts once these change.
  const heads = (page) => page.evaluate(() => {
    const out = [];
    document.querySelector('.tiptap-host .tiptap').editor.state.doc.forEach((n) => { if (n.type.name === 'columns') out.push(n.textContent.slice(0, 12)); });
    return out.slice(2).join('|');
  });
  // A focus without a click: the tall document's middle may be a gap between pages.
  const key = async (page, k) => { await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').focus()); await page.keyboard.press(`${MOD}+${k}`); await pause(); };
  const exact = (text, label) => verify(shapes, (v) => v.every((s) => s.text === text), (v) => `${label} (${json(v.map((s) => [s.parts, s.text.length - text.length]))})`);
  await key(a, 'Shift+z');
  const columned = (await verify(shapes, (v) => v.every((s) => s.parts >= 3 && s.text === plain.text), (v) => `A's redo of columns again (${json(v.map((s) => s.parts))})`))[0];
  const before = await heads(a);
  await typeInPart(a, `Along ${lorem.repeat(6)}`, 2);
  await pause();
  const [longA] = await verify(shapes, (v) => v[0].text.length === plain.text.length + 750 && v[0].text === v[1].text, (v) => `A's typing reaches B (${json(v.map((s) => s.parts))})`);
  check((await heads(a)) !== before, `and the flow moves text across parts anew`);
  await key(a, 'z');
  await exact(plain.text, `A's undo of the typing the flow split takes it back exactly`);
  await key(a, 'z');
  await exact(plain.text, `A's undo of the columns then too`);
  await key(a, 'Shift+z');
  await key(a, 'Shift+z');
  await exact(longA.text, `A's redo of both gives the typing back exactly`);
  await key(a, 'z');
  await exact(plain.text, `A's undo of the redone typing the flow moved leaves nothing behind`);
  const beforeB = await heads(a);
  await typeInPart(b, `Blong ${lorem.repeat(6)}`, 2);
  await pause();
  await verify(shapes, (v) => v[0].text.length === plain.text.length + 750 && v[0].text === v[1].text, (v) => `B's typing reaches A (${json(v.map((s) => s.parts))})`);
  check((await heads(a)) !== beforeB, `and A's flow moves text across parts anew`);
  await key(b, 'z');
  await exact(plain.text, `B's undo takes back its typing that A's flow split`);
  await a.evaluate(() => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let at = null;
    ed.state.doc.forEach((n, off) => { if (n.type.name === 'columns' && at === null && off > 0 && !/^C\d/.test(n.firstChild.textContent)) at = off + 2 + 3; });
    ed.chain().focus().setTextSelection({ from: at, to: at + 30 }).deleteSelection().run();
  });
  await pause();
  await key(a, 'z');
  await exact(plain.text, `undoing a deletion in a split-off part puts the text back in its place`);
  await key(a, 'z');
  await verify(shapes, (v) => v.every((s) => s.text === plain.text && s.parts === 0), (v) => `and the columns go (${json(v.map((s) => s.parts))})`);

  // Layout and field passes on fresh docs, A the repairer: what they derive is written once,
  // both converge, each client's undo and redo are exact, an orphan square stays settled.
  {
    const ev = (page, code, arg) => page.evaluate(([c, x]) => new Function('ed', 'x', c)(document.querySelector('.tiptap-host .tiptap').editor, x), [code, arg]);
    const shape = (page) => page.evaluate(() => {
      const doc = document.querySelector('.tiptap-host .tiptap').editor.state.doc;
      let parts = 0, tables = 0, squares = 0;
      const toc = [], refs = [];
      doc.forEach((n) => { if (n.type.name === 'columns') parts++; });
      doc.descendants((n) => {
        if (n.type.name === 'table') tables++;
        if (n.type.name === 'image' && String(n.attrs.src).startsWith('data:image/svg+xml')) squares++;
        if (n.type.name === 'tableOfContents') toc.push(JSON.stringify(n.attrs.entries));
        if (n.type.name === 'crossRef') refs.push(n.attrs.text);
      });
      return { text: doc.textContent, parts, tables, squares, toc: toc.join(), refs: refs.join() };
    });
    const shapes = async () => [await shape(a), await shape(b)];
    const exact = (text, label) => verify(shapes, (v) => v.every((s) => s.text === text), (v) => `${label} (${json(v.map((s) => [s.parts, s.text.length - text.length]))})`);
    const load = async (content) => {
      await a.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: d }), content);
      await pause(); await pause();
      for (const p of [a, b]) await p.evaluate(() => window.__yjsUndo.undoManager.clear());
    };
    // The updates either side sends while both stay idle.
    const idle = async (ms = 3000) => {
      let n = 0;
      for (const end = Date.now() + ms; Date.now() < end;) {
        await a.waitForTimeout(250);
        for (const p of [a, b]) n += await p.evaluate(() => window.__yOut.length);
        await relay();
      }
      return n;
    };
    const P = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const H = (text) => ({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] });
    const typeAfter = (page, after, text) => ev(page, `let at = null;
      ed.state.doc.descendants((n, p) => { if (at === null && n.isText && n.text.includes(x[0])) at = p + n.text.indexOf(x[0]) + x[0].length; return at === null; });
      ed.chain().focus().setTextSelection(at).insertContent(x[1]).run();`, [after, text]);
    const typeInPart = (page, text, k0) => ev(page, `let k = 0, at = null;
      ed.state.doc.forEach((n, o) => { if (n.type.name === 'columns' && ++k === x[1]) at = o + 6; });
      ed.chain().focus().setTextSelection(at).insertContent(x[0]).run();`, [text, k0]);
    const columns = async () => { await ev(a, 'ed.chain().focus().setTextSelection(3).setColumns(2).run()'); await pause(); await pause(); };

    // A updates the contents while B types into a heading, before either hears the other.
    await load([{ type: 'tableOfContents', attrs: { index: 'toc', entries: [{ text: 'Old', level: 1, page: 1 }] } },
      ...['Alpha', 'Beta', 'Gamma'].flatMap((h) => [H(h), ...Array.from({ length: 12 }, (_, i) => P(`${h}${i} ${lorem.repeat(2)}`))])]);
    let base = (await shape(a)).text;
    await ev(a, 'ed.commands.updateIndexes()');
    await typeAfter(b, 'Beta', ' Zed');
    await pause(); await pause();
    const [toc] = await verify(shapes, (v) => v[0].text === v[1].text && v[0].toc === v[1].toc && v[0].text.split('Beta Zed').length === 2 && v[0].text.replace(' Zed', '') === base,
      (v) => `contents updated by A while B types into a heading: one text, the same rows (${json(v.map((s) => s.text.length - base.length))})`);
    check(/Gamma/.test(toc.toc) && !/Old/.test(toc.toc) && await idle() === 0, `the rows are the headings, and both are quiet after (${toc.toc.slice(0, 80)})`);
    await key(b, 'z');
    await exact(base, `B's undo takes its heading typing alone`);
    await key(a, 'z');
    await verify(shapes, (v) => v.every((s) => s.text === base && s.toc === toc.toc), () => `A's undo changes nothing, an update being off the stack`);
    await key(b, 'Shift+z');
    await exact(toc.text, `B's redo gives the typing back`);
    await ev(b, 'ed.commands.updateIndexes()');
    await pause(); await pause();
    await verify(shapes, (v) => v.every((s) => s.toc.includes('Beta Zed')) && v[0].toc === v[1].toc, () => `B's update reaches A`);

    // A long table under whole-document columns: the flow cuts it over pages; both type in cells.
    const cell = (t) => ({ type: 'tableCell', content: [P(t)] });
    await load([P('Above.'), { type: 'table', content: Array.from({ length: 90 }, (_, r) => ({ type: 'tableRow', content: ['a', 'b'].map((c) => cell(`${c}${r} ${lorem}`)) })) }, P('Below.')]);
    await columns();
    const [cut] = await verify(shapes, (v) => v.every((s) => s.tables >= 2 && s.text === v[0].text) && v[0].tables === v[1].tables, (v) => `the flow cuts the table over pages on both (${json(v.map((s) => [s.parts, s.tables]))})`);
    check(await idle() === 0, `and both are quiet after`);
    await typeAfter(a, 'a20 ', 'Aword ');
    await typeAfter(b, 'b70 ', 'Bword ');
    await pause(); await pause();
    let [both] = await verify(shapes, (v) => v[0].text === v[1].text && v[0].text.split('Aword').length === 2 && v[0].text.split('Bword').length === 2, (v) => `typing in cells of two parts converges, each word once (${json(v.map((s) => s.text.length - cut.text.length))})`);
    await key(a, 'z');
    await exact(both.text.replace('Aword ', ''), `A's undo takes its cell word alone`);
    await key(b, 'z');
    await exact(cut.text, `B's undo its own`);
    await key(a, 'Shift+z');
    await exact(both.text.replace('Bword ', ''), `A's redo gives its word back`);
    await key(a, 'z'); await key(a, 'z');
    await verify(shapes, (v) => v.every((s) => s.parts === 0 && s.tables === 1 && s.text === cut.text), (v) => `A's undo of the columns gives one table back (${json(v.map((s) => [s.parts, s.tables]))})`);

    // Footnotes long enough to run over pages; A and B type into two at once.
    await load([...Array.from({ length: 24 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `N${i} ${lorem.repeat(2)}` }, { type: 'noteRef', attrs: { id: `n${i}`, kind: 'footnote', text: String(i + 1) } }] })),
      { type: 'noteSection', content: Array.from({ length: 24 }, (_, i) => ({ type: 'note', attrs: { id: `n${i}`, kind: 'footnote', text: String(i + 1) }, content: [{ type: 'text', text: `Note${i} ${lorem.repeat(4)}` }] })) }]);
    base = (await shape(a)).text;
    await typeAfter(a, 'Note5 ', 'Anote ');
    await typeAfter(b, 'Note19 ', 'Bnote ');
    await pause(); await pause();
    [both] = await verify(shapes, (v) => v[0].text === v[1].text && v[0].text.split('Anote').length === 2 && v[0].text.split('Bnote').length === 2, (v) => `typing in two footnotes over pages converges (${json(v.map((s) => s.text.length - base.length))})`);
    check(await idle() === 0, `and both are quiet after`);
    await key(b, 'z');
    await exact(both.text.replace('Bnote ', ''), `B's undo takes its note text alone`);
    await key(a, 'z');
    await exact(base, `A's undo its own`);
    await key(a, 'Shift+z'); await key(b, 'Shift+z');
    await exact(both.text, `both redos give both back`);

    // Page numbers in the body: typing moves pages, and the field rounds send nothing.
    await load(Array.from({ length: 40 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `G${i} ${lorem.repeat(2)} page ` }, { type: 'pageNumber' }, { type: 'text', text: ' of ' }, { type: 'pageCount' }] })));
    base = (await shape(a)).text;
    await typeAfter(a, 'G1 ', `Along ${lorem.repeat(8)}`);
    await typeAfter(b, 'G30 ', 'Bword ');
    await pause(); await pause();
    [both] = await verify(shapes, (v) => v[0].text === v[1].text && v[0].text.split('Bword').length === 2, (v) => `page numbers: both edits converge (${json(v.map((s) => s.text.length - base.length))})`);
    check(await idle() === 0, `and the page number rounds send nothing`);
    await key(a, 'z');
    await exact(both.text.replace(`Along ${lorem.repeat(8)}`, ''), `A's undo takes its typing alone`);
    await key(b, 'z');
    await exact(base, `B's its own`);

    // B's pages differ from A's: a page reference is the repairer's, written once.
    const taller = await b.addStyleTag({ content: '.tiptap-host .tiptap p { line-height: 3 !important; }' });
    await load([{ type: 'paragraph', content: [{ type: 'text', text: 'See page ' }, { type: 'crossRef', attrs: { name: 'tgt', format: 'page', text: '1' } }] },
      ...Array.from({ length: 25 }, (_, i) => P(`F${i} ${lorem.repeat(3)}`)), { type: 'paragraph', content: [{ type: 'text', text: 'Target', marks: [{ type: 'bookmark', attrs: { name: 'tgt' } }] }] }]);
    await typeAfter(b, 'F3 ', 'Bword ');
    await pause(); await pause();
    const quiet = await idle(4000);
    const refs = await shapes();
    check(quiet === 0 && refs[0].refs === refs[1].refs && refs[0].refs !== '1', `a page reference, pages differing per client, settles on the repairer's page (${quiet} updates, ${json(refs.map((s) => s.refs))})`);
    await taller.evaluate((el) => el.remove());

    // Three steps, each with a flow joined; undoing past the flows joined to redo items and
    // redoing gives every step's text back exactly.
    await load(Array.from({ length: 50 }, (_, i) => P(`C${i} ${lorem.repeat(2)}`)));
    await columns();
    const t = [(await shape(a)).text];
    await typeInPart(a, `One ${lorem.repeat(5)}`, 2); await pause(); t.push((await shape(a)).text);
    await typeInPart(a, `Two ${lorem.repeat(4)}`, 4); await pause(); t.push((await shape(a)).text);
    await ev(a, `let k = 0, at = null; ed.state.doc.forEach((n, o) => { if (n.type.name === 'columns' && ++k === 3) at = o + 5; });
      ed.chain().focus().setTextSelection({ from: at, to: at + 200 }).deleteSelection().run();`);
    await pause(); t.push((await shape(a)).text);
    for (let i = 2; i >= 0; i--) { await key(a, 'z'); await exact(t[i], `A's undo back to step ${i}`); }
    for (let i = 1; i <= 3; i++) { await key(a, 'Shift+z'); await exact(t[i], `A's redo forward to step ${i}`); }
    for (let i = 2; i >= 1; i--) { await key(a, 'z'); await exact(t[i], `A's undo again to step ${i}`); }
    for (let i = 2; i <= 3; i++) { await key(a, 'Shift+z'); await exact(t[i], `A's redo again to step ${i}`); }

    // A square whose paster left, settled by the repairer after its own typing: no undo of
    // A's brings it back, also where the flow moved the text around it.
    const SQ = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%2224%22%20height=%2224%22%20id=%22qzzzzzzzzk1%22%3E%3Crect%20width=%2224%22%20height=%2224%22%20fill=%22%23e5e7eb%22/%3E%3C/svg%3E';
    for (const cols of [false, true]) {
      const tag = cols ? 'columns: ' : '';
      await load([{ type: 'paragraph', content: [{ type: 'text', text: 'Pic ' }, { type: 'image', attrs: { src: SQ, alt: 'Alt words' } }, { type: 'text', text: ' tail' }] },
        ...Array.from({ length: cols ? 50 : 3 }, (_, i) => P(`C${i} ${lorem.repeat(2)}`))]);
      if (cols) await columns();
      const settled = (await shape(a)).text.replace('Pic  tail', 'Pic Alt words tail');
      if (cols) await typeInPart(a, `Typed ${lorem.repeat(5)}`, 2);
      else await ev(a, 'ed.chain().focus().setTextSelection(3).insertContent("Typed ").run()');
      await pause();
      await a.evaluate(async (u) => (await import(u)).dropOrphanPictures(document.querySelector('.tiptap-host .tiptap').editor.view, ['zzzzzzzz']), '/src/lib/editor/paste.ts');
      await pause();
      const [dropped] = await verify(shapes, (v) => v.every((s) => s.squares === 0 && s.text.includes('Alt words')) && v[0].text === v[1].text, (v) => `${tag}the repairer settles the orphan square as its alt text (${json(v.map((s) => s.squares))})`);
      await key(a, 'z');
      await verify(shapes, (v) => v.every((s) => s.squares === 0 && s.text === settled), (v) => `${tag}A's undo of its typing brings no square back (${json(v.map((s) => [s.squares, s.text.length - settled.length]))})`);
      await key(a, 'Shift+z');
      await verify(shapes, (v) => v.every((s) => s.squares === 0 && s.text === dropped.text), (v) => `${tag}A's redo gives the typing back, no square (${json(v.map((s) => [s.squares, s.text.length - dropped.text.length]))})`);
    }
  }

  // A smaller paper moves a frame at the right edge once, in the page setup's own undo step.
  const pageKey = async (key) => { await a.click('[data-tab="layout"]'); await a.click('[data-cmd="pageSize"]'); await a.click(`[data-cmd="pageSize-${key}"]`); await pause(); };
  await pageKey('A4');
  await pick(a, 'orientation', 'orientation-portrait');
  await pause();
  await a.evaluate((src) => {
    const frame = (wrapOffset, wrapOffsetY) => ({ type: 'image', attrs: { src, alt: '', width: 100, height: 40, wrap: 'through', inFront: true, wrapOffset, wrapOffsetY } });
    document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Framed' }, frame(13, 1), frame(1, 3)] }] });
  }, PNG);
  await pause();
  const onPaper = () => Promise.all([a, b].map((page) => page.evaluate(() => {
    const { doc } = document.querySelector('.tiptap-host .tiptap').editor.state, at = [];
    doc.descendants((n) => { if (n.type.name === 'image') at.push([n.attrs.wrapOffset, n.attrs.wrapOffsetY]); });
    return { at: JSON.stringify(at), doc: JSON.stringify(doc.toJSON()), width: Math.round(document.querySelector('.page, .pm-page, .paper').getBoundingClientRect().width) };
  })));
  const same = (v) => v[0].doc === v[1].doc && v[0].width === v[1].width;
  const places = (v) => json(v.map((s) => [s.at, s.width]));
  const [large] = await verify(onPaper, (v) => same(v) && v[0].at === '[[13,1],[1,3]]', (v) => `both hold the frames (${places(v)})`);
  await pageKey('A5');
  const [small] = await verify(onPaper, (v) => same(v) && v[0].width < large.width && /^\[\[(?!13)[\d.]+,1\],\[1,3\]\]$/.test(v[0].at), (v) => `a smaller paper moves the frame at the edge alone, alike for both (${places(v)})`);
  await a.waitForTimeout(800);
  await pause();
  await verify(onPaper, (v) => same(v) && v[0].at === small.at, (v) => `and moves it once (${places(v)})`);
  await undo(a);
  await verify(onPaper, (v) => same(v) && v[0].doc === large.doc && v[0].width === large.width, (v) => `A's undo gives both the paper and the frames back (${places(v)})`);
  await redo(a);
  await verify(onPaper, (v) => same(v) && v[0].doc === small.doc && v[0].width === small.width, (v) => `A's redo moves them for both again (${places(v)})`);

  check(!pageErrors.length, `no uncaught page errors ${pageErrors.join(' | ')}`);
} catch (e) {
  check(false, `collab undo run threw: ${e}`);
} finally {
  await browser.close();
  if (server) process.kill(-server.pid);
}
process.exit(failures.length ? 1 : 0);
