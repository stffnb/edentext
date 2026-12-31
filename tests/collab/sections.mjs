// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Two clients on one Yjs doc (relayed by this script) with three sections, a header each: a
// section break put in, undone and redone beside the other's typing, header edits and page
// setup. Both end alike, every header on its own section's page. And a footnote longer than its
// page that one types in, on a later page, while the other types in the text above it.
import { MOD, answerUnsaved, checker, collectErrors, devServer, openApp, settle, until } from '../browser.mjs';
import { DOCS, state } from '../dom/longNotes.mjs';

const PORT = +(process.env.COLLAB_PORT ?? 4391);
const ONLY = process.env.CASE;
const { check, failures } = checker();
const server = await devServer(PORT);
const { browser, page: a, pageErrors } = await openApp(PORT);
const b = await (await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' })).newPage();
collectErrors(b, pageErrors, 'B: ');
b.on('dialog', (d) => d.accept().catch(() => {}));
await answerUnsaved(b);

const load = async (page, mode) => {
  await page.goto(`http://localhost:${PORT}/?undo=${mode}`, { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('edentext-user-name', 'Client'); });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__undoYjs && document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 30_000 });
  await page.waitForTimeout(1000);
};
const HOST = "document.querySelector('.tiptap-host .tiptap').editor";
const headers = (page) => page.evaluate(() => [...document.querySelectorAll('.hf-zone.hf-header')].map((z) => z.textContent.trim()));
const texts = (page) => page.evaluate(`(() => { const out = []; ${HOST}.state.doc.forEach((p) => out.push(p.textContent)); return out; })()`);

// The file: Zero | One, one b | Two, two b, each section with the header H0, H1, H2.
const file = async () => a.evaluate(async () => {
  const { buildDocx } = await import('/src/lib/export/docx.ts');
  const { EMPTY_HF_SET } = await import('/src/lib/storage/headerFooter.ts');
  const p = (text, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
  const S = { sectionBreak: true, breakBefore: 'page' };
  const zone = (text) => ({ type: 'doc', content: [p(text)] });
  const doc = { type: 'doc', content: [p('Zero'), p('zero b'), p('One', S), p('one b'), p('Two', S), p('two b')] };
  const set = (text) => ({ ...EMPTY_HF_SET, header: zone(text) });
  const out = await buildDocx(doc, undefined, 'portrait', { ...set('H0'), sections: [set('H0'), set('H1'), set('H2')] });
  return [...(out instanceof Blob ? new Uint8Array(await out.arrayBuffer()) : out)];
});

let relayOn = true;
const relay = async () => {
  if (!relayOn) return;
  for (const [from, to] of [[a, b], [b, a]]) {
    const out = await from.evaluate(() => window.__yOut.splice(0));
    if (out.length) await to.evaluate((us) => { for (const u of us) window.__undoYjs.applyRemote(window.__yjsUndo.ydoc, Uint8Array.from(u), 'relay'); }, out);
  }
};
const pause = async () => { await a.waitForTimeout(800); await relay(); await a.waitForTimeout(150); await relay(); };
const start = async () => {
  await load(a, 'yjs');
  await load(b, 'yjs-join');
  await a.waitForFunction(() => window.__yjsUndo);
  await a.setInputFiles('input.file-input[accept*=".odt"]', { name: 'sections.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(await file()) });
  await until(async () => (await headers(a)).length === 3);
  await a.waitForTimeout(1000);
  const state = await a.evaluate(() => [...window.__undoYjs.Y.encodeStateAsUpdate(window.__yjsUndo.ydoc)]);
  await b.evaluate((s) => {
    const { Y, attachYjsUndo } = window.__undoYjs;
    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, Uint8Array.from(s), 'relay');
    window.__yjsUndo = attachYjsUndo(document.querySelector('.tiptap-host .tiptap').editor, ydoc);
    window.__yjsUndo.setRepairer(() => false);
    window.__yjsUndo.applyState();
  }, state);
  for (const page of [a, b]) await page.evaluate(() => {
    window.__yOut = [];
    window.__yjsUndo.ydoc.on('update', (u, origin) => { if (origin !== 'relay') window.__yOut.push([...u]); });
  });
  await until(async () => (await headers(b)).length === 3);
};
const caretIn = (page, text) => page.evaluate(`(() => { const ed = ${HOST}; let at = 0; ed.state.doc.forEach((p, o) => { if (p.textContent.startsWith(${JSON.stringify(text)})) at = o + 1 + p.content.size; }); ed.commands.focus(at); })()`);
const type = async (page, text, more) => { await caretIn(page, text); await page.keyboard.type(more); };
const openHeader = async (page, n) => {
  const zone = page.locator('.hf-zone.hf-header').nth(n);
  await zone.scrollIntoViewIfNeeded();
  await zone.dblclick({ timeout: 5000 }).catch(() => zone.dispatchEvent('dblclick'));
  await page.waitForSelector('.hf-active .tiptap');
};
const editHeader = async (page, n, more) => { await openHeader(page, n); await page.keyboard.type(more); await page.keyboard.press('Escape'); await page.waitForTimeout(200); };
const layout = async (page, cmd) => {
  await page.click('[data-tab="layout"]');
  await page.click('[data-cmd="breaks"]');
  await page.click(`[data-cmd="${cmd}"]`);
};
const breakAt = async (page, text) => { await caretIn(page, text); await layout(page, 'sectionBreak-nextPage'); };
const undo = async (page) => { await page.evaluate(`${HOST}.commands.focus()`); await page.keyboard.press(`${MOD}+z`); };
const redo = async (page) => { await page.evaluate(`${HOST}.commands.focus()`); await page.keyboard.press(`${MOD}+Shift+z`); };

const shows = async (what, want) => {
  let got;
  const ok = await until(async () => {
    await relay();
    got = [await headers(a), await headers(b)];
    return got.every((h) => JSON.stringify(h) === JSON.stringify(want));
  }, 5000).catch(() => false);
  const [ta, tb] = [await texts(a), await texts(b)];
  check(ok !== false && JSON.stringify(got[0]) === JSON.stringify(want) && JSON.stringify(got[1]) === JSON.stringify(want) && JSON.stringify(ta) === JSON.stringify(tb),
    `${what}: want ${want} | A ${got[0]} | B ${got[1]}${JSON.stringify(ta) === JSON.stringify(tb) ? '' : ` | texts ${ta} / ${tb}`}`);
};

const OPEN = ['H0', 'H1', 'H2'], BROKEN = ['H0', 'H1', 'H1', 'H2'];
// Each: what A and B do (with the line between them open or cut), and what must show.
const CASES = {
  async 'break in 1, B types in 2'() {
    relayOn = false;
    await breakAt(a, 'one b'); await type(b, 'two b', ' typed');
    relayOn = true; await pause(); await shows('put in', BROKEN);
    await undo(a); await pause(); await shows('undone', OPEN);
    await redo(a); await pause(); await shows('redone', BROKEN);
  },
  async 'break first, then B edits the header of 2'() {
    await breakAt(a, 'one b'); await pause(); await shows('put in', BROKEN);
    await editHeader(b, 3, ' new'); await pause(); await shows('edited', ['H0', 'H1', 'H1', 'H2 new']);
    await undo(a); await pause(); await shows('undone', ['H0', 'H1', 'H2 new']);
    await redo(a); await pause(); await shows('redone', ['H0', 'H1', 'H1', 'H2 new']);
    await undo(b); await pause(); await shows("B's undo", BROKEN);
  },
  async 'break while B has the header of 2 open'() {
    await openHeader(b, 2); await b.keyboard.type(' ab');
    await breakAt(a, 'one b'); await pause();
    if (await b.locator('.hf-active .tiptap').count()) { await b.keyboard.type('cd'); await b.keyboard.press('Escape'); await pause(); await shows('typed on', ['H0', 'H1', 'H1', 'H2 abcd']); }
    else await shows('put in', ['H0', 'H1', 'H1', 'H2 ab']);
  },
  async 'break and header edit at once'() {
    relayOn = false;
    await breakAt(a, 'one b'); await a.waitForTimeout(700); await editHeader(b, 2, ' new'); await b.waitForTimeout(700);
    relayOn = true; await pause(); await shows('put in', ['H0', 'H1', 'H1', 'H2 new']);
    await undo(a); await pause(); await shows('undone', ['H0', 'H1', 'H2 new']);
    await redo(a); await pause(); await shows('redone', ['H0', 'H1', 'H1', 'H2 new']);
  },
  async 'breaks at once'() {
    relayOn = false;
    await breakAt(a, 'zero b'); await breakAt(b, 'two b'); await a.waitForTimeout(700);
    relayOn = true; await pause(); await shows('put in', ['H0', 'H0', 'H1', 'H2', 'H2']);
    await undo(a); await pause(); await shows('undone', ['H0', 'H1', 'H2', 'H2']);
    await undo(b); await pause(); await shows('both undone', OPEN);
  },
  async 'break and page setup at once'() {
    relayOn = false;
    await breakAt(a, 'one b'); await a.waitForTimeout(700);
    await caretIn(b, 'two b'); await layout(b, 'sectionStart-odd'); await b.waitForTimeout(700);
    relayOn = true; await pause();
    const starts = (page) => page.evaluate(() => { const l = window.__yjsUndo.ydoc.getMap('state'); return [...l.entries()].filter(([k]) => k.startsWith('layout/sections/')).map(([, v]) => v).sort((x, y) => x.at - y.at).map((v) => v.set.startsOn ?? '-').join(); });
    await shows('put in', BROKEN);
    check(await starts(a) === '-,-,odd' && await starts(b) === '-,-,odd', `the last section starts on an odd page (${await starts(a)} | ${await starts(b)})`);
    await undo(b); await pause();
    check(await starts(a) === '-,-,-' && await starts(b) === '-,-,-', `B's one undo takes that back (${await starts(a)} | ${await starts(b)})`);
    await shows("B's undo", BROKEN);
    await undo(a); await pause(); await shows('undone', OPEN);
  },
  async 'a section deleted while B edits the next header'() {
    relayOn = false;
    await a.evaluate(`(() => { const ed = ${HOST}; const at = []; ed.state.doc.forEach((p, o) => at.push(o)); ed.chain().focus().setTextSelection({ from: at[1] + 7, to: at[3] + 6 }).deleteSelection().run(); })()`);
    await a.waitForTimeout(700);
    await editHeader(b, 2, ' new'); await b.waitForTimeout(700);
    const [head] = await headers(a);
    relayOn = true; await pause(); await shows('deleted', [head, 'H2 new']);
    await undo(a); await pause(); await shows('undone', ['H0', 'H1', 'H2 new']);
  },
  async 'B undoes a header after the break'() {
    await editHeader(b, 2, ' old'); await pause();
    await breakAt(a, 'one b'); await pause(); await shows('put in', ['H0', 'H1', 'H1', 'H2 old']);
    await undo(b); await pause(); await shows("B's undo", BROKEN);
    await undo(a); await pause(); await shows('undone', OPEN);
  },
  async 'typed in a long note and above it'() {
    await a.evaluate((body) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(body), DOCS['before the notes of the next pages']());
    const alike = async (label) => {
      let all;
      await until(async () => { await pause(); all = await Promise.all([a, b].map(texts)); return `${all[0]}` === `${all[1]}`; });
      for (const page of [a, b]) await settle(page, true);
      const [x, y] = await Promise.all([a, b].map(state));
      check(`${all[0]}` === `${all[1]}` && JSON.stringify([x.at, x.ids]) === JSON.stringify([y.at, y.ids]) && x.parts.length > 2 && !x.off && !x.over && x.ordered, `${label}: both have the same words on the same pages (${x.parts} | ${y.parts}, off ${x.off})`);
      return { at: x.at, parts: x.parts, text: all[0].join('') };
    };
    const { at, parts, text } = await alike('a long note');
    const put = (page, word) => page.evaluate(([word]) => {
      const { editor } = document.querySelector('.tiptap-host .tiptap');
      editor.state.doc.descendants((n, pos) => { const i = n.isText ? n.text.indexOf(`k${word}k`) : -1; if (i >= 0) editor.chain().focus(null, { scrollIntoView: false }).setTextSelection(pos + i).run(); });
    }, [word]);
    const words = Object.keys(at), inNote = words.filter((w) => +w >= 50_000 && at[w] === parts[1])[40], above = words.filter((w) => +w < 50_000 && at[w] === 1)[20];
    await put(a, inNote); await put(b, above);
    const [mine, theirs] = ['alpha beta gamma '.repeat(12), 'uno due tre '.repeat(12)];
    let typing = true;
    const typed = Promise.all([a.keyboard.type(mine, { delay: 10 }), b.keyboard.type(theirs, { delay: 10 })]).then(() => { typing = false; });
    while (typing) await relay();
    await typed;
    const both = await alike('typed at once');
    check(both.text.length === text.length + mine.length + theirs.length && both.text.includes(mine) && both.text.includes(theirs), 'no letter is lost or doubled');
    for (let n = 0; n < 40 && (await texts(a)).join('').includes('alpha'); n++) await undo(a);
    const undone = await alike("A's undo");
    check(undone.text.includes(theirs) && undone.text.length === text.length + theirs.length, "A's undo leaves what B typed");
  },
};
try {
  for (const [name, run] of Object.entries(CASES)) {
    if (ONLY && !name.includes(ONLY)) continue;
    console.log(name);
    relayOn = true;
    await start();
    try { await run(); } catch (e) { check(false, `${name}: ${e.message.split('\n')[0]}`); }
  }
  check(pageErrors.length === 0, `no page errors${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
} finally {
  await browser.close();
  server.kill();
}
process.exit(failures.length ? 1 : 0);
