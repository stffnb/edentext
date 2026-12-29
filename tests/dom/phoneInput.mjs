// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Writing with a phone's keyboard, where Android composes every word and names no key: nothing
// doubled, lost or out of place, the caret behind what was written, our AutoCorrect in step.
// run.mjs calls it; alone: `DOM_PORT=n [BROWSER=webkit] node tests/dom/phoneInput.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, openApp, previewServer } from '../browser.mjs';
import { lines, openPhone, phoneKeyboard, phoneOf, setDoc } from './phone.mjs';

const p = (...content) => ({ type: 'paragraph', content: content.filter(Boolean).map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) });
const doc = (...content) => ({ type: 'doc', content });
const picture = { type: 'image', attrs: { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=', width: 40, height: 40 } };
const box = (t) => ({ type: 'textBox', attrs: { width: 200, height: 80 }, content: [p(t)] });
const table = (...cells) => ({ type: 'table', content: [{ type: 'tableRow', content: cells.map((c) => ({ type: 'tableCell', content: [p(...c)] })) }] });
const list = (...items) => ({ type: 'bulletList', content: items.map((c) => ({ type: 'listItem', content: [p(...c)] })) });

// Name, text, caret, what is done, the blocks it leaves.
const CASES = [
  ['words and Enter', doc(p()), 1, async (k) => { await k.type('Hallo welt'); await k.enter(); await k.word('zwei'); }, ['Hallo welt', 'zwei|']],
  ['a word in the middle', doc(p('abcd')), 3, (k) => k.word('XY'), ['abXY|cd']],
  ['a suggestion for the last word', doc(p('das its')), 'end', async (k) => { await k.replace('its', 'ist'); await k.space(); }, ['das ist |']],
  ['a list and out of it', doc(list(['eins'])), 'end', async (k) => { await k.enter(); await k.word('zwei'); await k.enter(); await k.enter(); await k.word('raus'); }, ['eins', 'Zwei', 'raus|']],
  ['a table cell', doc(table([''], ['b']), p()), 4, async (k) => { await k.type('neu da'); await k.backspace(); }, ['Neu d|', 'b', '']],
  ['Backspace joins two paragraphs', doc(p('eins'), p('zwei')), 7, async (k) => { await k.backspace(); await k.word('X'); }, ['einsX|zwei']],
  ['Backspace in an empty cell', doc(table(['a'], ['']), p('x')), 9, (k) => k.backspace(), ['a', '|', 'x']],
  ['Backspace behind a table', doc(table(['a']), p('x')), 10, (k) => k.backspace(), null],
  ['a word behind a picture', doc(p('ab', picture)), 4, (k) => k.word('neu'), ['ab*neu|']],
  ['a word before a picture, taken back', doc(p(picture)), 1, async (k) => { await k.word('ab'); await k.backspace(2); }, ['|*']],
  ['a word behind a line break', doc(p('ab', { type: 'hardBreak' })), 4, (k) => k.word('neu'), ['ab*neu|']],
  ['a text box', doc(p('ab ', box('alt')), p('x')), 9, async (k) => { await k.type(' neu da'); await k.backspace(); await k.enter(); await k.word('zwei'); }, ['ab Alt neu d/zwei|', 'x']],
  ['an empty text box', doc(p(box('')), p('x')), 3, async (k) => { await k.type('eins zwei'); }, ['Eins zwei|', 'x']],
  ['a word within a text box', doc(p(box('abcd')), p('x')), 5, async (k) => { await k.word('XY'); await k.swipe('Z'); }, ['abXYZ|cd', 'x']],
  ['a suggestion in a text box', doc(p(box('das its')), p('x')), 10, async (k) => { await k.replace('its', 'ist'); await k.space(); }, ['das ist |', 'x']],
  ['a selection in a text box', doc(p(box('one two')), p('x')), { from: 3, to: 6 }, (k) => k.word('neu'), ['neu| two', 'x']],
  ['a suggestion in a cell', doc(table(['das its'], ['b']), p('x')), 11, async (k) => { await k.replace('its', 'ist'); await k.space(); await k.word('so'); }, ['das ist so|', 'b', 'x']],
  ['a selection over two paragraphs', doc(p('eins'), p('zwei')), { from: 3, to: 9 }, (k) => k.word('neu'), ['eineu|ei']],
  ['AutoCorrect, quotes', doc(p()), 1, (k) => k.type('"ja" don\'t so'), ['“ja” don’t so|']],
  ['AutoCorrect, a dash at Enter', doc(p()), 1, async (k) => { await k.type('Eins - zwei'); await k.enter(); }, ['Eins – zwei', '|']],
];

export async function phoneInput(browser, port, check, pageErrors) {
  if (!phoneOf(browser)) return;
  const { context, page } = await openPhone(browser, port, pageErrors, 'phone input: ');
  const same = (got, want, what) => check(JSON.stringify(got) === JSON.stringify(want), `phone, ${what}${JSON.stringify(got) === JSON.stringify(want) ? '' : `: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`}`);
  try {
    const k = await phoneKeyboard(page);
    for (const [name, content, caret, act, want] of CASES) {
      await setDoc(page, content, caret);
      await act(k);
      await page.waitForTimeout(80);
      if (want) same(await lines(page), want, name);
      const stray = await page.evaluate(() => JSON.stringify(document.querySelector('.tiptap-host .tiptap').editor.getJSON()).match(/"textStyle"/g)?.length ?? 0);
      check(!stray, `phone, ${name}: no formatting brought in`);
    }
    // The whole table stands, the paragraph still behind it (the browser's own moved it into the cell).
    same(await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').querySelectorAll('table table').length), 0, 'no table within a cell');

    // One undo takes a correction back and leaves what was typed.
    await setDoc(page, doc(p()), 1);
    await k.word("don't");
    await page.waitForTimeout(80);
    same(await lines(page), ['don’t|'], 'AutoCorrect in a word');
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.undo());
    same((await lines(page)).map((l) => l.replace('|', '')).join().includes("'"), true, 'undo brings the typed apostrophe back');

    // Bold chosen first, then written.
    await setDoc(page, doc(p('vor ')));
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.chain().focus().toggleBold().run());
    await k.type('fett ja');
    same(await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.getJSON().content[0].content.map((n) => [n.text, !!n.marks])), [['vor ', false], ['fett ja', true]], 'bold before writing');

    // The header, and the find box.
    await page.locator('.hf-zone.hf-header').first().dblclick();
    await page.waitForSelector('.hf-active .tiptap');
    await k.type('Kopf da');
    await k.enter();
    await k.word('zwei');
    await k.backspace(4);
    await k.backspace();
    same(await lines(page, '.hf-active .tiptap'), ['Kopf da|'], 'header text');
  } finally { await context.close(); }
  await recorded(browser, port, check, pageErrors, same);
}

// The same with changes recorded, whose marks are drawn around the word being composed.
async function recorded(browser, port, check, pageErrors, same) {
  const { context, page } = await openPhone(browser, port, pageErrors, 'phone recording: ');
  try {
    const k = await phoneKeyboard(page);
    await page.locator('.ribbon-tab[data-tab="review"]').first().tap();
    await page.locator('.ribbon [data-cmd="trackChanges"]').first().tap();
    const name = page.locator('dialog[open] input').first();
    await name.fill('Ada');
    await name.press('Enter');
    await page.waitForTimeout(200);
    for (const [what, content, caret, act, want] of [
      ['a new paragraph', doc(p('eins')), 'end', async () => { await k.enter(); await k.type('neu da'); }, ['eins', 'Neu da|']],
      ['a word in the middle', doc(p('abcd')), 3, () => k.word('XY'), ['abXY|cd']],
      ['a suggestion', doc(p('das its')), 'end', () => k.replace('its', 'ist'), ['das itsst|']],
      ['over two paragraphs', doc(p('Eins'), p('zwei')), { from: 3, to: 9 }, () => k.type('neu da'), 'Eineu daei'],
      ['over three paragraphs', doc(p('eins'), p('zwei'), p('drei')), { from: 3, to: 15 }, () => k.swipe('neu'), 'eineuei'],
      ['a text box', doc(p(box('abcd')), p('x')), 5, () => k.type('XY z'), ['aAbXY z|cd', 'x']],
      ['a cell', doc(table(['abcd']), p('x')), 6, () => k.type('XY z'), ['aAbXY z|cd', 'x']],
      ['behind a picture', doc(p('ab', picture)), 4, () => k.word('neu'), ['ab*neu|']],
    ]) {
      await setDoc(page, content, caret);
      await act();
      await page.waitForTimeout(80);
      // One string: what is left once every change is accepted; refused, the text is as it was.
      const settle = (cmd) => page.evaluate((cmd) => { const { editor } = document.querySelector('.tiptap-host .tiptap'); editor.commands[cmd](true); return editor.state.doc.textBetween(0, editor.state.doc.content.size, '/'); }, cmd);
      if (typeof want !== 'string') { same(await lines(page), want, `recording, ${what}`); continue; }
      same(await settle('acceptRevisions'), want, `recording, ${what}, accepted`);
      await setDoc(page, content, caret);
      await act();
      await page.waitForTimeout(80);
      same(await settle('rejectRevisions'), content.content.map((n) => n.content[0].text).join('/'), `recording, ${what}, refused`);
    }
  } finally { await context.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(PORT);
  const { browser, pageErrors } = await openApp(PORT);
  try {
    await phoneInput(browser, PORT, check, pageErrors);
    check(!pageErrors.length, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
