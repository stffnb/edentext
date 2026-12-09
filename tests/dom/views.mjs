// Web, draft and outline view are views: a switch with the caret in the body, a cell or a
// list leaves the document, the caret and the page count alone, and edits typed in a view
// make the document the same edits make in print layout (docs/architecture/views.md); outline
// view lists a multi-column section's headings.
import { join } from 'node:path';
import { ROOT, MOD } from '../browser.mjs';

const MODES = ['web', 'draft', 'outline'];

export async function checkViews({ page, check, doc = '17-sections.odt' }) {
  const pageCount = () => page.evaluate(() => +(/of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '')?.[1] ?? 0));
  const pagesBack = (n) => page.waitForFunction((n) => {
    const m = /of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '');
    return m && +m[1] === n && !document.querySelector('.paper[data-pageless]');
  }, n, { timeout: 15_000 }).catch(() => {});
  const state = () => page.evaluate(() => {
    const ed = document.querySelector('.tiptap').editor;
    return { json: JSON.stringify(ed.getJSON()), sel: `${ed.state.selection.from}-${ed.state.selection.to}` };
  });
  const setView = async (mode) => {
    await page.click('#ribbon-tab-view');
    await page.click(`[data-cmd="view-${mode}"]`);
    await page.waitForFunction((m) => (document.querySelector('.paper')?.dataset.view ?? 'print') === m, mode, { timeout: 5000 });
  };
  // The editor takes the focus a frame later: keys typed before that go to the ribbon.
  const select = async (pos) => {
    await page.evaluate((pos) => document.querySelector('.tiptap').editor.chain().focus().setTextSelection(pos).run(), pos);
    await page.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror'), null, { timeout: 5000 });
  };
  const load = async () => {
    await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus', doc));
    await page.waitForFunction(() => document.querySelector('.tiptap')?.textContent.trim(), null, { timeout: 30_000 });
    await page.waitForTimeout(1500);
  };
  // The first text spot of each kind, and a few body paragraphs to edit (last first).
  const spots = () => page.evaluate(() => {
    const ed = document.querySelector('.tiptap').editor;
    const kinds = {};
    const body = [];
    ed.state.doc.descendants((n, pos) => {
      if (!n.isTextblock || n.textContent.length < 4) return true;
      const $p = ed.state.doc.resolve(pos + 1);
      const names = Array.from({ length: $p.depth + 1 }, (_, d) => $p.node(d).type.name);
      const kind = names.some((t) => t === 'tableCell' || t === 'tableHeader') ? 'cell' : names.includes('listItem') ? 'list' : 'body';
      kinds[kind] ??= pos + 2;
      if (kind === 'body' && body.length < 3) body.push(pos + 3);
      return true;
    });
    return { kinds, body: body.reverse() };
  });
  const edit = async (body) => {
    for (const [i, pos] of body.entries()) {
      await select(pos);
      await page.keyboard.type(`v${i}`);
      await page.keyboard.press('Enter');
      await page.keyboard.type(`added ${i}`);
      if (i % 2) await page.keyboard.press('Backspace');
    }
  };

  await load();
  await setView('print');
  await pagesBack(await pageCount());
  const pages = await pageCount();
  const start = await state();
  const { kinds, body } = await spots();
  const kept = [];
  for (const mode of MODES) {
    for (const [kind, pos] of Object.entries(kinds)) {
      await select(pos);
      const before = await state();
      await setView(mode);
      const during = await state();
      await setView('print');
      await pagesBack(pages);
      const after = await state();
      const n = await pageCount();
      if (during.json !== start.json || after.json !== start.json || during.sel !== before.sel || after.sel !== before.sel || n !== pages) {
        kept.push(`${mode}/${kind}: sel ${before.sel}→${during.sel}→${after.sel}, ${pages}→${n} pages`);
      }
    }
  }
  check(Object.keys(kinds).length === 3 && !kept.length,
    `a switch to web, draft or outline view and back keeps the document, the caret in body, cell and list, and the page count (${Object.keys(kinds)}; ${kept.join('; ') || 'all kept'})`);

  // The same keys in print layout and in each view.
  await edit(body);
  const ref = await state();
  await pagesBack(await pageCount());
  const refPages = await pageCount();
  const differ = [];
  for (const mode of MODES) {
    await load();
    await setView(mode);
    await edit(body);
    const typed = (await state()).json;
    for (let k = 0; k < 30 && (await state()).json !== start.json; k++) await page.keyboard.press(`${MOD}+z`);
    const undone = (await state()).json === start.json;
    for (let k = 0; k < 30 && (await state()).json !== typed; k++) await page.keyboard.press(`${MOD}+Shift+z`);
    await setView('print');
    await pagesBack(refPages);
    const s = await state();
    if (s.json !== ref.json || !undone || await pageCount() !== refPages) differ.push(`${mode}: ${s.json === ref.json ? '' : 'document differs, '}${undone ? '' : 'undo short, '}${await pageCount()}/${refPages} pages`);
  }
  check(!differ.length, `edits typed in web, draft and outline view make the document print layout makes, undo and redo there included (${differ.join('; ') || 'same'})`);

  // A multi-column section is body text: outline view lists its headings, in one column,
  // and hides the rest of it.
  await page.evaluate(() => {
    const t = (text) => [{ type: 'text', text }];
    document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [
      { type: 'heading', attrs: { level: 1 }, content: t('Top') }, { type: 'paragraph', content: t('body') },
      { type: 'columns', attrs: { count: 2 }, content: [{ type: 'paragraph', content: t('before') },
        { type: 'heading', attrs: { level: 2 }, content: t('In columns') }, { type: 'paragraph', content: t('after') }] },
      { type: 'heading', attrs: { level: 1 }, content: t('Last') },
    ] });
  });
  await setView('outline');
  const outlined = await page.evaluate(() => {
    const shown = [...document.querySelectorAll('.tiptap :is(p, h1, h2)')].filter((el) => el.getClientRects().length);
    const cols = document.querySelector('.tiptap .columns-node');
    return { text: shown.map((el) => el.textContent).join('|'), columns: cols && getComputedStyle(cols).columnCount };
  });
  await setView('print');
  check(outlined.text === 'Top|In columns|Last' && outlined.columns === '1',
    `outline view lists a columns section's headings, in one column (${JSON.stringify(outlined)})`);
}
