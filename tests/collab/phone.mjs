// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A phone in a shared session: its keyboard composes word by word while the other writes in
// the same paragraph, a cell and a text box; no letter is lost or doubled, and both hold the
// same. Real relay and dev server; BROWSER=chromium (Android's compositions) or webkit.
import { checker, collectErrors, devServer, openApp, until } from '../browser.mjs';
import { startRelay } from '../../relay/server.mjs';
import { lines, openPhone, phoneKeyboard, ready } from '../dom/phone.mjs';

const PORT = +(process.env.COLLAB_PHONE_PORT ?? 5010);
const RELAY_PORT = +(process.env.COLLAB_PHONE_RELAY_PORT ?? 5011);
process.env.RELAY_PORT = String(RELAY_PORT);
const { check, failures } = checker();
const relay = await startRelay({ port: RELAY_PORT });
const server = await devServer(PORT);
const { browser, page: a, pageErrors } = await openApp(PORT);
const ED = '.tiptap-host .tiptap';
const p = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) });
const START = { type: 'doc', content: [
  p('Shared words here'), p({ type: 'textBox', attrs: { width: 200, height: 80 }, content: [p('In the box')] }),
  { type: 'table', content: [{ type: 'tableRow', content: ['One', 'Two'].map((t) => ({ type: 'tableCell', content: [p(t)] })) }] }, p('End'),
] };
const live = (page) => page.waitForFunction(() => window.__collab?.view()?.status === 'live', null, { timeout: 20_000 });
/** Puts the caret `by` characters behind where `find` starts. */
const caret = (page, find, by) => page.evaluate(([q, find, by]) => {
  const { editor } = document.querySelector(q); let at = null;
  editor.state.doc.descendants((n, pos) => { const i = n.isText ? n.text.indexOf(find) : -1; if (at === null && i >= 0) at = pos + i + by; });
  editor.chain().focus().setTextSelection(at).run();
}, [ED, find, by]);
/** Writes there without the focus, as the other side. */
const insert = (page, find, by, text) => page.evaluate(([q, find, by, text]) => {
  const { editor } = document.querySelector(q); let at = null;
  editor.state.doc.descendants((n, pos) => { const i = n.isText ? n.text.indexOf(find) : -1; if (at === null && i >= 0) at = pos + i + by; });
  editor.view.dispatch(editor.state.tr.insertText(text, at));
}, [ED, find, by, text]);
const plain = async (page) => (await lines(page)).map((l) => l.replace('|', ''));

let phone;
try {
  collectErrors(a, pageErrors, 'desktop: ');
  await a.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  await a.evaluate(() => { localStorage.clear(); localStorage.setItem('edentext-user-name', 'Anna'); });
  await a.reload({ waitUntil: 'load' });
  await ready(a);
  await a.evaluate(([q, doc]) => document.querySelector(q).editor.commands.setContent(doc), [ED, START]);
  await a.click('.ribbon [data-cmd="share"]');
  await a.click('dialog[open] [data-cmd="collabStart"]');
  await live(a);
  const link = await a.getAttribute('dialog[open] [data-link="edit"] [data-url]', 'data-url');
  await a.click('dialog[open] .actions .primary');
  phone = await openPhone(browser, PORT, pageErrors, 'phone: ');
  const b = phone.page;
  await b.evaluate(() => localStorage.setItem('edentext-user-name', 'Ben'));
  await b.goto(link, { waitUntil: 'load' });
  await b.reload({ waitUntil: 'load' });
  await ready(b);
  await live(b);
  const k = await phoneKeyboard(b);
  // The phone's word goes behind `find`; the other's text at `mark`, letter by letter between.
  for (const [where, find, word, mark, by, other, want] of [
    ['the other writes before the word', 'Shared', 'newword', 'Shared', 0, 'Our ', 'Our Shared newword words here'],
    ['the other writes behind it', 'words', 'addon', 'here', 4, ' now', 'Our Shared newword words addon here now'],
    ['in a text box', 'In the', 'green', 'In', 0, 'Now ', 'Now In the green box'],
    ['in a cell', 'Two', 'three', 'Two', 0, 'A ', 'A Two three'],
  ]) {
    await caret(b, find, find.length);
    await k.space();
    for (let i = 0; i < Math.max(word.length, other.length); i++) {
      if (i < word.length) await (k.android ? k.compose(word.slice(0, i + 1)) : k.word(word[i]));
      if (i < other.length) await insert(a, mark, by && by + i, other[i]);
      await b.waitForTimeout(120);
    }
    if (k.android) await k.commit(word);
    let got;
    const same = await until(async () => { got = [await plain(a), await plain(b)]; return got[0].includes(want) && JSON.stringify(got[0]) === JSON.stringify(got[1]); }, 5000).then((r) => r !== false, () => false);
    check(same, `phone in a session, ${where}: both have "${want}"${same ? '' : ` (${JSON.stringify(got)})`}`);
  }
  check(!pageErrors.length, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
} finally {
  await phone?.context.close();
  await browser.close();
  if (server) try { process.kill(-server.pid); } catch { /* gone */ }
  await relay.close?.();
}
process.exit(failures.length ? 1 : 0);
