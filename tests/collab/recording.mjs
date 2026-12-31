// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Recording in a session is the document's: one writer's switch and protection hold for
// everyone, a late joiner and a reader included, no undo lifts them, and a reader's own
// change reaches nobody. Real relay and dev server; any engine (BROWSER).
import { checker, collectErrors, devServer, openApp, until, answerUnsaved, MOD } from '../browser.mjs';
import { startRelay } from '../../relay/server.mjs';

const PORT = +(process.env.RECORDING_PORT ?? 4988);
const RELAY_PORT = +(process.env.RECORDING_RELAY_PORT ?? 4989);
process.env.RELAY_PORT = String(RELAY_PORT);
const { check, failures } = checker();
const relay = await startRelay({ port: RELAY_PORT });
const server = await devServer(PORT);
const { browser, page: a, pageErrors } = await openApp(PORT);
const URL0 = `http://localhost:${PORT}/`;
async function client(name) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  await ctx.addInitScript((n) => { if (!localStorage.getItem('edentext-user-name')) localStorage.setItem('edentext-user-name', n); localStorage.setItem('edentext-markup-change-place', 'pane'); }, name);
  const page = await ctx.newPage();
  collectErrors(page, pageErrors, `${name}: `);
  page.on('dialog', (d) => d.accept().catch(() => {}));
  await answerUnsaved(page);
  return page;
}
const ED = '.tiptap-host .tiptap';
const ready = (page) => page.waitForFunction((q) => document.querySelector(q)?.editor, ED, { timeout: 30_000 });
const live = (page) => page.waitForFunction(() => window.__collab?.view()?.status === 'live', null, { timeout: 20_000 });
const TC = '/src/lib/storage/trackChanges.svelte.ts';
const state = (page) => page.evaluate(async (u) => { const m = await import(u); return `${m.recordChanges() ? 'on' : 'off'}/${m.recordLock() ? 'locked' : 'open'}`; }, TC);
const set = (page, fn, arg) => page.evaluate(async ([u, f, x]) => (0, eval)(f)(await import(u), x), [TC, fn.toString(), arg]);
const marks = (page) => page.evaluate((q) => { const out = []; document.querySelector(q).editor.state.doc.descendants((n) => { for (const m of n.marks) if (m.type.name === 'insertion') out.push(`${m.attrs.author}:${n.text}`); }); return out.join('|'); }, ED);
const text = (page) => page.evaluate((q) => document.querySelector(q).editor.state.doc.textContent, ED);
const all = async (pages, want) => { let got; const ok = await until(async () => { got = await Promise.all(pages.map(state)); return got.every((g) => g === want); }, 8000).then((r) => r !== false, () => false); return [ok && got.every((g) => g === want), got.join(' ')]; };
try {
  await a.goto(URL0, { waitUntil: 'load' });
  await a.evaluate(() => { localStorage.clear(); localStorage.setItem('edentext-user-name', 'Anna'); localStorage.setItem('edentext-markup-change-place', 'pane'); });
  await a.reload({ waitUntil: 'load' });
  await ready(a);
  await a.click(ED);
  await a.keyboard.type('Start. ');
  await a.click('.ribbon [data-cmd="share"]');
  await a.click('dialog[open] [data-cmd="collabStart"]');
  await live(a);
  const link = await a.getAttribute('dialog[open] [data-link="edit"] [data-url]', 'data-url');
  const viewLink = await a.getAttribute('dialog[open] [data-link="view"] [data-url]', 'data-url');
  await a.click('dialog[open] .actions .primary');
  const b = await client('Ben');
  await b.goto(link, { waitUntil: 'load' }); await ready(b); await live(b);
  const c = await client('Rea');
  await c.goto(viewLink, { waitUntil: 'load' }); await ready(c); await live(c);
  let [ok, got] = await all([a, b, c], 'off/open');
  check(ok, `everyone starts not recording (${got})`);

  // A switches recording on through the ribbon: everyone records.
  await a.click('.ribbon-tab:has-text("Review")');
  await a.click('.ribbon [data-cmd="trackChanges"]');
  [ok, got] = await all([a, b, c], 'on/open');
  check(ok, `A's switch turns recording on for the joiner and the reader (${got})`);
  await b.click(ED);
  await b.keyboard.press(`${MOD}+ArrowDown`);
  await b.keyboard.type('Ben writes.');
  await b.waitForTimeout(1200);
  check((await marks(a)).includes('Ben:Ben writes.'), `the joiner's typing arrives recorded under its name (${await marks(a)})`);

  // A's undo takes back A's typing, never the switch.
  await a.click(ED);
  await a.keyboard.press(`${MOD}+z`);
  await a.waitForTimeout(600);
  check(await state(a) === 'on/open' && await state(b) === 'on/open', `an undo leaves recording on (${await state(a)})`);

  // The joiner protects the changes: locked for all; nobody honest can switch off or accept.
  await set(b, (m) => { m.setRecordLock({ key: 'n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg=' }); m.setRecordChanges(true); });
  [ok, got] = await all([a, b, c], 'on/locked');
  check(ok, `the joiner's protection locks everyone (${got})`);
  await set(a, (m) => m.setRecordChanges(false));
  const acc = await a.evaluate((q) => document.querySelector(q).editor.commands.acceptRevisions(true), ED);
  await a.waitForTimeout(500);
  check(await state(a) === 'on/locked' && !acc && (await marks(b)).includes('Ben writes.'), `locked, A can neither stop recording nor accept (${await state(a)}, accept ${acc})`);
  check(await a.isDisabled('.ribbon [data-cmd="trackChanges"]'), 'A\'s recording button is greyed under the lock');

  // A late joiner comes into the locked, recording session.
  const d = await client('Dora');
  await d.goto(link, { waitUntil: 'load' }); await ready(d); await live(d);
  [ok, got] = await all([d], 'on/locked');
  check(ok, `a late joiner is locked and recording (${got})`);
  await d.click(ED);
  await d.keyboard.press(`${MOD}+ArrowDown`);
  await d.keyboard.type(' Dora too.');
  await d.waitForTimeout(1200);
  check((await marks(a)).includes('Dora: Dora too.'), `its typing is recorded (${await marks(a)})`);

  // A reader lifting the lock in its own tab changes nobody else's.
  await set(c, (m) => { m.setRecordLock(null); m.setRecordChanges(false); });
  await c.waitForTimeout(1500);
  check(await state(a) === 'on/locked' && await state(b) === 'on/locked' && await state(d) === 'on/locked', `a reader's own change reaches no writer (${await state(a)} ${await state(b)} ${await state(d)})`);

  // Lifted by one writer (who knew the password), it is lifted for all; then off for all.
  await set(d, (m) => m.setRecordLock(null));
  [ok, got] = await all([a, b, d], 'on/open');
  check(ok, `lifting the protection lifts it for every writer (${got})`);
  await set(a, (m) => m.setRecordChanges(false));
  [ok, got] = await all([a, b, d], 'off/open');
  check(ok, `switching off stops recording for all (${got})`);
  await b.keyboard.type(' Plain.');
  await b.waitForTimeout(1000);
  check(!(await marks(a)).includes('Plain') && (await text(a)).includes('Plain.'), `typing is plain again (${await marks(a)})`);

  // A cell's shading recorded by one is rejected by another, and an undo there brings it back.
  const fills = (page) => page.evaluate((q) => { const out = []; document.querySelector(q).editor.state.doc.descendants((n) => { if (n.type.name === 'tableCell') out.push(`${n.attrs.backgroundColor ?? 'none'}${n.attrs.revFormat ? `:${n.attrs.revFormat.author}` : ''}`); }); return out.join(' '); }, ED);
  const seen = async (want) => { let now; await until(async () => { now = await Promise.all([a, b, d].map(fills)); return now.every((f) => f === want); }, 8000).catch(() => {}); return [now.every((f) => f === want), now.join(' | ')]; };
  const run = (page, fn) => page.evaluate(([q, f]) => (0, eval)(f)(document.querySelector(q).editor), [ED, fn.toString()]);
  await run(a, (ed) => ed.commands.insertContentAt(ed.state.doc.content.size, '<table><tbody><tr><td><p>x</p></td><td><p>y</p></td></tr></tbody></table><p></p>'));
  await seen('none none');
  await set(a, (m) => m.setRecordChanges(true));
  await all([a, b, d], 'on/open');
  await run(a, (ed) => { let at = 0; ed.state.doc.descendants((n, p) => { if (n.isText && n.text === 'x') at = p; }); ed.chain().setTextSelection(at).setCellAttribute('backgroundColor', '#ff0000').run(); });
  [ok, got] = await seen('#ff0000:Anna none');
  check(ok, `a cell's shading is recorded for everyone (${got})`);
  await run(b, (ed) => { let at = 0; ed.state.doc.descendants((n, p) => { if (n.isText && n.text === 'x') at = p; }); ed.chain().setTextSelection(at).rejectRevisions(false).run(); });
  [ok, got] = await seen('none none');
  check(ok, `the joiner's reject takes it off for everyone (${got})`);
  await run(b, (ed) => ed.commands.undo());
  [ok, got] = await seen('#ff0000:Anna none');
  check(ok, `its undo brings the shading and the record back (${got})`);
  await set(a, (m) => m.setRecordChanges(false));
  await all([a, b, d], 'off/open');

  // A recorded drag is one move for both writers: its undo takes back that alone, the other's
  // reject puts the thing back, and undoing the reject brings a record that can be rejected again.
  const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const p = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) });
  const json = (page) => page.evaluate((q) => JSON.stringify(document.querySelector(q).editor.getJSON()), ED);
  const spot = (word, from = 0) => a.evaluate(([q, word, from]) => {
    const { view } = document.querySelector(q).editor;
    let pos = -1;
    view.state.doc.descendants((n, at) => { if (pos < 0 && n.isText && n.text.includes(word)) pos = at + n.text.indexOf(word) + (from < 0 ? word.length : from); });
    const c = view.coordsAtPos(pos, from < 0 ? -1 : 1);
    return { x: c.left, y: (c.top + c.bottom) / 2 };
  }, [ED, word, from]);
  const drag = async (from, to, hold) => {
    await a.mouse.move(from.x, from.y); await a.mouse.down(); await a.waitForTimeout(hold);
    await a.mouse.move(from.x + 6, from.y + 3, { steps: 3 }); await a.mouse.move(to.x, to.y, { steps: 12 });
    await a.waitForTimeout(60); await a.mouse.up(); await a.waitForTimeout(300);
  };
  const cards = (page) => page.locator('.revisions-pane .card').evaluateAll((els) => els.map((el) => `${el.querySelector('b').textContent}:${el.querySelector('.kind').textContent}`).sort().join());
  const even = async (want) => { let now; await until(async () => { now = await Promise.all([a, b].map(json)); return now[0] === now[1] && (want == null || now[0] === want); }, 8000).catch(() => {}); return now[0] === now[1] && (want == null || now[0] === want); };
  const wrapped = { type: 'textBox', attrs: { width: 160, height: 80, wrap: 'left' }, content: [p('inside')] };
  const DRAGS = [
    ['text', 'alpha bravo charlie', async () => {
      await drag(await spot('bravo '), await spot('bravo ', -1), 0);
      await a.waitForTimeout(300);
      await drag(await spot('bravo', 2), await spot('foxtrot', -1), 300);
    }],
    ['a picture in the line', { type: 'image', attrs: { src: PIC, width: 120, height: 60 } }, async () => {
      const box = await a.locator(`${ED} img[src]:visible`).first().boundingBox();
      await drag({ x: box.x + 60, y: box.y + 30 }, await spot('foxtrot', -1), 100);
    }],
    ['a text box beside the text', wrapped, async () => {
      const box = await a.locator(`${ED} .textbox-rotor:visible`).first().boundingBox();
      await drag({ x: box.x + 60, y: box.y + 1 }, { x: box.x + 90, y: (await spot('hotel')).y }, 100);
    }],
  ];
  for (const [name, thing, act] of DRAGS) {
    await a.evaluate(([q, content]) => document.querySelector(q).editor.commands.setContent({ type: 'doc', content }), [ED, [p(thing, ' delta'), p('echo foxtrot golf'), p('hotel india'), p('juliet'), p('Ben: ')]]);
    await a.waitForTimeout(1200);
    await set(a, (m) => m.setRecordChanges(true));
    await all([a, b], 'on/open');
    await b.click(ED);
    await b.keyboard.press(`${MOD}+ArrowDown`);
    await b.keyboard.type('first');
    check(await even(), `${name}: both sides start equal`);
    const before = await json(a);
    await act();
    const moved = await json(a);
    check(moved !== before && await even(moved), `${name} dragged while recording: both sides equal`);
    await b.keyboard.type(' more');
    await b.waitForTimeout(300);
    await even();
    const lists = await Promise.all([a, b].map(cards));
    check(lists.every((l) => l === 'Anna:Moved,Ben:Inserted'), `${name}: one move in both lists (${lists.join(' | ')})`);
    const more = (doc) => doc.replace('"first"', '"first more"');
    const both = await json(a);
    await a.locator(ED).focus();
    await a.keyboard.press(`${MOD}+z`);
    check(await even(more(before)), `${name}: undo takes back the own move alone`);
    await a.keyboard.press(`${MOD}+Shift+z`);
    check(await even(both), `${name}: redo brings it again`);
    for (const round of ['', ' again']) {
      await b.locator('.revisions-pane li').filter({ hasText: 'Moved' }).locator('.actions button').last().click();
      check(await even(more(before)), `${name}: the other's reject puts it back${round}`);
      await b.locator(ED).focus();
      await b.keyboard.press(`${MOD}+z`);
      check(await even(both), `${name}: undoing the reject brings the record back${round}`);
    }
    await set(a, (m) => m.setRecordChanges(false));
    await all([a, b], 'off/open');
  }

  // Restrict Editing is the document's too: every writer enforces it, undo and a late joiner included.
  const ER = '/src/lib/storage/editRestriction.svelte.ts';
  const mode = (page) => page.evaluate(async (u) => (await import(u)).restrictionMode() ?? 'none', ER);
  const restrict = (page, r) => page.evaluate(async ([u, x]) => (await import(u)).setEditRestriction(x), [ER, r]);
  const modes = async (pages, want) => { let got = []; await until(async () => { got = await Promise.all(pages.map(mode)); return got.every((g) => g === want); }, 8000).catch(() => {}); return [got.every((g) => g === want), got.join(' ')]; };
  await restrict(a, { mode: 'readOnly' });
  [ok, got] = await modes([a, b, c, d], 'readOnly');
  check(ok, `A's restriction holds for every client (${got})`);
  const before = await text(a);
  await b.evaluate((q) => { const ed = document.querySelector(q).editor; ed.commands.insertContentAt(1, 'Sneaky '); ed.commands.undo(); }, ED);
  await b.waitForTimeout(1200);
  check(await text(a) === before && await text(b) === before, `a restricted joiner's edit and undo reach nobody (${(await text(a)).slice(0, 60)})`);
  const e = await client('Emil');
  await e.goto(link, { waitUntil: 'load' }); await ready(e); await live(e);
  [ok, got] = await modes([e], 'readOnly');
  check(ok, `a late joiner comes in restricted (${got})`);
  await restrict(b, { mode: 'forms' });
  [ok, got] = await modes([a, d, e], 'forms');
  check(ok, `a changed restriction reaches everyone (${got})`);
  await restrict(c, null);
  await c.waitForTimeout(1200);
  check(await mode(a) === 'forms', `a reader's lifting reaches no writer (${await mode(a)})`);
  await restrict(d, null);
  [ok, got] = await modes([a, b, e], 'none');
  check(ok, `lifted by one writer, it is lifted for all (${got})`);
  await a.waitForTimeout(1500);

  // Idle: nothing is sent.
  const sent = (page) => page.evaluate(() => window.__collab.session.stats.sent.join());
  const s0 = [await sent(a), await sent(b)];
  await a.waitForTimeout(3000);
  const s1 = [await sent(a), await sent(b)];
  check(s0[0] === s1[0] && s0[1] === s1[1], `idle, the binding sends nothing (${s0[0] === s1[0]}, ${s0[1] === s1[1]})`);
  check(pageErrors.length === 0, `no page errors ${pageErrors.join('|').slice(0, 400)}`);
} finally {
  await browser.close();
  if (server) try { process.kill(-server.pid); } catch {}
  await relay.close();
}
console.log(failures.length ? `FAILED ${failures.length}` : 'all ok');
process.exit(failures.length ? 1 : 0);
