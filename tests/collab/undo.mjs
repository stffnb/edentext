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
    if (out.length) await to.evaluate((us) => { for (const u of us) window.__undoYjs.Y.applyUpdate(window.__yjsUndo.ydoc, Uint8Array.from(u), 'relay'); }, out);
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
  await a.keyboard.press(`${MOD}+z`);
  await pause();
  const undone = await spot();
  await a.keyboard.press(`${MOD}+Shift+z`);
  await pause();
  const redone = await spot();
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

  check(!pageErrors.length, `no uncaught page errors ${pageErrors.join(' | ')}`);
} catch (e) {
  check(false, `collab undo run threw: ${e}`);
} finally {
  await browser.close();
  if (server) process.kill(-server.pid);
}
process.exit(failures.length ? 1 : 0);
