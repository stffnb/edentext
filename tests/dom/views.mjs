// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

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

  // Page thumbnails and the page grid need pages: asking for them in draft view brings print
  // layout back, and a pageless view chosen over the thumbnails turns the navigator to headings.
  const viewNow = () => page.evaluate(() => document.querySelector('.paper')?.dataset.view ?? 'print');
  const navTab = () => page.evaluate(() => document.querySelector('[id^="nav-tab-"][aria-selected="true"]')?.id ?? null);
  const paged = [];
  await setView('draft');
  if (!await page.$('#nav-tab-pages')) await page.click('[data-cmd="navigator"]');
  await page.click('#nav-tab-pages');
  await page.waitForFunction(() => !document.querySelector('.paper[data-pageless]'), null, { timeout: 5000 }).catch(() => {});
  if (await viewNow() !== 'print') paged.push(`pages tab left ${await viewNow()}`);
  await setView('draft');
  await page.waitForFunction(() => document.querySelector('#nav-tab-headings')?.getAttribute('aria-selected') === 'true', null, { timeout: 5000 }).catch(() => {});
  if (await navTab() !== 'nav-tab-headings' || await viewNow() !== 'draft') paged.push(`draft over thumbnails: ${await viewNow()}, ${await navTab()}`);
  await page.click('[data-cmd="navigator"]');
  await page.click('[data-cmd="pagesAcross"]');
  await page.click('.ribbon-menu button:nth-child(2)');
  await page.waitForFunction(() => !document.querySelector('.paper[data-pageless]'), null, { timeout: 5000 }).catch(() => {});
  if (await viewNow() !== 'print') paged.push(`multiple pages left ${await viewNow()}`);
  await page.click('[data-cmd="pagesAcross"]');
  await page.click('.ribbon-menu button:nth-child(1)');
  check(!paged.length, `the pages tab and Multiple Pages switch draft view to print layout; draft view over the pages tab shows headings (${paged.join('; ') || 'all'})`);
}

// Draft view draws a dotted line where Print Layout starts a page by the flow: each line's
// position opens a page in print layout, every page is opened by one or by a break the
// document asks for, the lines follow typing, and a short text still fills the window.
export async function checkDraftBreaks({ page, check, docs = ['tests/corpus/21-spacing-split.odt', 'tests/corpus/20-index-footer.docx', 'tests/corpus/18-table-sections.odt', 'tests/corpus/09-headerfooter.odt', 'docs/showcase/thesis.docx'] }) {
  const setView = async (mode) => {
    await page.click('#ribbon-tab-view');
    await page.click(`[data-cmd="view-${mode}"]`);
    await page.waitForFunction((m) => (document.querySelector('.paper')?.dataset.view ?? 'print') === m, mode, { timeout: 5000 });
  };
  const breaksNow = () => page.evaluate(() => {
    const ed = document.querySelector('.tiptap').editor;
    return ed.state.plugins.find((p) => p.key.startsWith('pageBreaks$')).getState(ed.state).draftBreaks;
  });
  // Settled: the same page starts and status-bar pages for a while.
  const settled = async () => {
    let last = '';
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(500);
      const now = `${await breaksNow()}|${await page.evaluate(() => document.querySelector('.statusbar')?.textContent)}`;
      if (now === last) return;
      last = now;
    }
  };
  // In print layout: every break opens the page after its predecessor's, every page is opened.
  const inPrint = (breaks) => page.evaluate((breaks) => {
    const view = document.querySelector('.tiptap').editor.view;
    const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => ({ r: s.getBoundingClientRect(), blank: s.classList.contains('blank') }));
    const pageAt = (y) => sheets.findIndex((s) => y >= s.r.top - 12 && y < s.r.bottom + 12) + 1;
    const bad = [];
    const opened = new Set();
    for (const p of breaks) {
      let top, before;
      if (view.state.doc.resolve(p).parent.inlineContent) {
        top = view.coordsAtPos(p, 1).top + 1;
        before = view.coordsAtPos(p - 1, 1).bottom - 1;
      } else {
        const el = view.nodeDOM(p);
        let prev = el?.previousElementSibling;
        for (let up = el; !prev && up && up !== view.dom; up = up.parentElement) prev = up.parentElement?.previousElementSibling;
        while (prev?.dataset?.pageBreakSpacer) prev = prev.previousElementSibling;
        if (!el || !prev) { bad.push(`${p}: no element`); continue; }
        top = el.getBoundingClientRect().top + 1;
        before = prev.getBoundingClientRect().bottom - 1;
      }
      if (pageAt(top) !== pageAt(before) + 1) bad.push(`${p}: page ${pageAt(before)}→${pageAt(top)}`);
      opened.add(pageAt(top));
    }
    // A break the document asks for, on a block, a table or an index.
    for (const el of view.dom.querySelectorAll('[data-page-break-before="page"], [data-section-break]')) {
      opened.add(pageAt(el.getBoundingClientRect().top + 1));
    }
    const unopened = sheets.map((s, i) => i + 1).filter((n) => n > 1 && !sheets[n - 1].blank && !opened.has(n));
    return { pages: sheets.length, bad, unopened };
  }, breaks);
  // In draft view: one dotted line at each break's own place.
  const inDraft = () => page.evaluate(() => {
    const view = document.querySelector('.tiptap').editor.view;
    const st = view.state.plugins.find((p) => p.key.startsWith('pageBreaks$')).getState(view.state);
    const lines = [...document.querySelectorAll('.draft-break')].map((l) => l.getBoundingClientRect().top);
    const missed = st.draftBreaks.filter((p) => {
      const y = view.state.doc.resolve(p).parent.inlineContent ? view.coordsAtPos(p, 1).top : view.nodeDOM(p)?.getBoundingClientRect().top;
      return !lines.some((l) => Math.abs(l - y) < 3);
    });
    return { lines: lines.length, breaks: st.draftBreaks.length, missed };
  });

  const issues = [];
  let total = 0;
  for (const doc of docs) {
    await setView('print');
    await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, doc));
    await page.waitForFunction(() => document.querySelector('.tiptap')?.textContent.trim(), null, { timeout: 30_000 });
    await settled();
    await setView('draft');
    await settled();
    const breaks = await breaksNow();
    const drawn = await inDraft();
    if (drawn.missed.length || drawn.lines > drawn.breaks) issues.push(`${doc}: draft lines ${JSON.stringify(drawn)}`);
    // The status bar counts the caret's page from them: the last page at the end.
    const pageAt = async (end) => {
      await page.evaluate((end) => { const ed = document.querySelector('.tiptap').editor; ed.chain().focus().setTextSelection(end ? ed.state.doc.content.size - 1 : 1).scrollIntoView().run(); }, end);
      await page.waitForTimeout(400);
      return page.evaluate(() => /(\d+) of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '')?.slice(1).map(Number));
    };
    const [first, last] = [await pageAt(false), await pageAt(true)];
    if (first?.[0] !== 1 || last?.[0] !== last?.[1]) issues.push(`${doc}: status bar pages ${first} … ${last}`);
    // Five new lines at the top move every break.
    await page.evaluate(() => document.querySelector('.tiptap').editor.chain().focus().setTextSelection(1).run());
    for (let k = 0; k < 5; k++) await page.keyboard.press('Enter');
    await settled();
    const typed = await breaksNow();
    const redrawn = await inDraft();
    if (redrawn.missed.length || (breaks.length && String(typed) === String(breaks))) issues.push(`${doc}: after typing ${JSON.stringify(redrawn)}`);
    await setView('print');
    await settled();
    const after = await inPrint(typed);
    if (after.bad.length || after.unopened.length) issues.push(`${doc} typed: ${JSON.stringify(after)}`);
    for (let k = 0; k < 5; k++) await page.keyboard.press(`${MOD}+z`);
    await settled();
    const before = await inPrint(breaks);
    if (before.bad.length || before.unopened.length) issues.push(`${doc}: ${JSON.stringify(before)}`);
    total += breaks.length;
  }
  check(total > 0 && !issues.length, `draft view's dotted lines stand where print layout opens a page, before and after typing (${total} breaks; ${issues.join('; ') || 'all in place'})`);

  // Written in draft view: a columns section is cut into pages there as in print layout, a
  // break before a table or an index has its labelled line, and Go to Page finds the start.
  const lorem = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ';
  const written = `<p>Intro.</p><div data-columns="2">${Array.from({ length: 40 }, (_, i) => `<p>Para ${i}. ${lorem.repeat(3)}</p>`).join('')}</div>`
    + `<table data-page-break-before="page"><tr><td><p>Cell A</p></td><td><p>Cell B</p></td></tr></table><p>Between.</p>`
    + `<div data-toc="toc" data-page-break-before="page"></div><p>After.</p>`;
  await setView('draft');
  await page.evaluate((h) => document.querySelector('.tiptap').editor.commands.setContent(h), written);
  await settled();
  const drafted = await page.evaluate(() => {
    const ed = document.querySelector('.tiptap').editor;
    const st = ed.state.plugins.find((p) => p.key.startsWith('pageBreaks$')).getState(ed.state);
    const before = (sel) => [...ed.view.dom.querySelectorAll(sel)].map((el) => el.previousElementSibling?.classList.contains('pb-draft-mark'));
    return { starts: st.draftStarts, pages: st.draftPages, doc: JSON.stringify(ed.getJSON()), marks: [...before('.tableWrapper'), ...before('.toc')] };
  });
  const colIssues = [];
  if (drafted.marks.length !== 2 || drafted.marks.some((m) => !m)) colIssues.push(`labelled lines before the table and the index: ${drafted.marks}`);
  const drawnCols = await inDraft();
  if (drawnCols.missed.length || drawnCols.breaks < 2) colIssues.push(`draft lines ${JSON.stringify(drawnCols)}`);
  // Go to Page: the caret and the window's top at the third page's start.
  await page.click('.statusbar [data-cmd="goToPage"]');
  await page.keyboard.type('3');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const went = await page.evaluate((start) => {
    const ed = document.querySelector('.tiptap').editor;
    const sc = document.querySelector('.editor').getBoundingClientRect();
    const y = ed.view.coordsAtPos(ed.state.selection.head).top;
    return { head: ed.state.selection.head, start, visible: y >= sc.top && y < sc.top + sc.height / 3, status: /(\d+) of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '')?.[1] };
  }, drafted.starts[drafted.pages.indexOf(3)]);
  if (!(went.head >= went.start && went.head <= went.start + 2) || !went.visible || went.status !== '3') colIssues.push(`go to page 3: ${JSON.stringify(went)}`);
  await setView('print');
  await settled();
  const printed = await inPrint(await breaksNow());
  const same = await page.evaluate(() => JSON.stringify(document.querySelector('.tiptap').editor.getJSON()));
  if (printed.bad.length || printed.unopened.length || printed.pages !== drafted.pages.at(-1)) colIssues.push(`print ${JSON.stringify(printed)} against draft pages ${drafted.pages}`);
  if (same !== drafted.doc) colIssues.push('print layout cut the columns section anew');
  check(!colIssues.length, `draft view cuts a columns section where print layout does, labels a break before a table or an index, and goes to a page's start (${colIssues.join('; ') || `${drafted.starts.length} starts`})`);

  // A short text fills the window in every view without pages.
  await page.evaluate(() => document.querySelector('.tiptap').editor.commands.setContent('<p>Short.</p>'));
  const short = [];
  for (const mode of ['web', 'draft', 'outline']) {
    await setView(mode);
    await page.waitForTimeout(400);
    const gap = await page.evaluate(() => {
      const sc = document.querySelector('.editor');
      const bottom = sc.getBoundingClientRect().top + sc.clientTop + sc.clientHeight - parseFloat(getComputedStyle(sc).paddingBottom);
      return Math.round(bottom - document.querySelector('.paper').getBoundingClientRect().bottom);
    });
    if (Math.abs(gap) > 2) short.push(`${mode}: ${gap}px short`);
  }
  await setView('print');
  check(!short.length, `a short text's sheet reaches the window's foot in web, draft and outline view (${short.join('; ') || 'all'})`);
}

// In print, web and draft view a click anywhere in a table's row puts the caret there and what
// is typed lands there: on a border the pointer could drag, too, and the floating bar, even
// moved down from a table's top out of view, leaves the caret's row (in a text box, its line) free.
export async function checkFloatingBars({ page, check }) {
  const setView = async (mode) => {
    await page.click('#ribbon-tab-view');
    await page.click(`[data-cmd="view-${mode}"]`);
    await page.waitForFunction((m) => (document.querySelector('.paper')?.dataset.view ?? 'print') === m, mode, { timeout: 5000 });
    await page.waitForTimeout(500);
  };
  const p = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const rows = Array.from({ length: 70 }, (_, i) => ({ type: 'tableRow', content: ['a', 'b'].map((c) => ({ type: 'tableCell', content: [p(`${c}${i}`)] })) }));
  const load = (...content) => page.evaluate((d) => document.querySelector('.tiptap').editor.commands.setContent(d), { type: 'doc', content });
  // Scrolls so that the element's top stands `off` px above the first line the pane shows.
  const scrollTo = (sel, index, off) => page.evaluate(([sel, index, off]) => {
    document.querySelector('.tiptap').editor.commands.setTextSelection(2);
    const sc = document.querySelector('.editor');
    const el = [...document.querySelectorAll(sel)].filter((e) => !e.closest('[data-page-break-spacer]'))[index];
    const top = Math.max(sc.getBoundingClientRect().top, sc.querySelector('.ruler')?.getBoundingClientRect().bottom ?? 0);
    sc.scrollTop += el.getBoundingClientRect().top - top + off;
  }, [sel, index, off]);
  // What a click at (x, y) and a letter do: the cell or box meant, and the bar over it.
  const press = async (x, y, bar) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 1);
    await page.mouse.up();
    await page.waitForTimeout(150);
    await page.keyboard.type('#');
    await page.waitForTimeout(50);
    return page.evaluate((bar) => {
      const { view, state } = document.querySelector('.tiptap').editor;
      const { $head } = state.selection;
      const c = view.coordsAtPos($head.pos);
      const td = view.domAtPos($head.pos).node.parentElement?.closest('td');
      const r = td?.getBoundingClientRect() ?? c;
      const b = document.querySelector(bar)?.getBoundingClientRect();
      return { text: $head.parent.textContent, heights: view.dom.querySelectorAll('tr[data-row-height], tr[style*="height"]').length,
        covered: !!b && b.top < r.bottom - 1 && b.bottom > r.top + 1 };
    }, bar);
  };
  const bad = [];
  let presses = 0;
  for (const mode of ['print', 'web', 'draft']) {
    await setView('print');
    await load(p('Intro'), { type: 'table', content: rows }, p('After'));
    await page.waitForFunction(() => +(/of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '')?.[1] ?? 0) > 1, null, { timeout: 15_000 }).catch(() => {});
    await setView(mode);
    // Into the first rows the pane shows with the table's top a little above it, and into rows after page 1.
    const spots = [[0, 40], [0, 300], ...[50, 57, 60].map((r) => [r, -300, r])];
    for (const [anchor, off, wanted] of spots) {
      for (const [dx, at] of [[60, 0.12], [60, 0.88], [3, 0.5]]) {
        await scrollTo('.tiptap tr', anchor, off);
        await page.waitForTimeout(80);
        const [row, ...spot] = await page.evaluate(([row, dx, at]) => {
          const sc = document.querySelector('.editor');
          const top = Math.max(sc.getBoundingClientRect().top, sc.querySelector('.ruler')?.getBoundingClientRect().bottom ?? 0);
          const name = (c) => c.textContent.replaceAll('#', '');
          const td = [...document.querySelectorAll('.tiptap td')].find((c) => (row ? name(c) === `b${row}` : name(c)[0] === 'b' && c.getBoundingClientRect().top > top + 1));
          const r = td.getBoundingClientRect();
          return [+name(td).slice(1), r.left + dx, r.top + r.height * at];
        }, [wanted, dx, at]);
        const got = await press(...spot, '.table-toolbar');
        presses++;
        if (!/#/.test(got.text) || got.text.replaceAll('#', '') !== `b${row}` || got.covered || got.heights) bad.push(`${mode} row ${row} at ${dx}/${at}: ${JSON.stringify(got)}`);
      }
    }
    // A text box taller than its bar's reach, its top out of view: the caret's line stays free.
    await load(p('Intro'), { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300, height: 700 }, content: Array.from({ length: 30 }, (_, i) => p(`Line ${i}`)) }] }, ...Array.from({ length: 60 }, () => p('After')));
    await page.waitForTimeout(300);
    await scrollTo('.tiptap .textbox-node', 0, 200);
    await page.waitForTimeout(80);
    const spot = await page.evaluate(() => {
      const sc = document.querySelector('.editor');
      const top = Math.max(sc.getBoundingClientRect().top, sc.querySelector('.ruler')?.getBoundingClientRect().bottom ?? 0);
      const r = [...document.querySelectorAll('.textbox-node p')].map((e) => e.getBoundingClientRect()).find((r) => r.top > top + 2);
      return [r.left + 20, r.top + r.height / 2];
    });
    const box = await press(...spot, '.tb-toolbar');
    presses++;
    if (!/^Line/.test(box.text.replace('#', '')) || !box.text.includes('#') || box.covered) bad.push(`${mode} box: ${JSON.stringify(box)}`);
  }
  await setView('print');
  check(!bad.length, `a click in any row of a long table puts the caret and the typing there, clear of the floating bar, in print, web and draft view (${presses} clicks; ${bad.length} wrong: ${bad.slice(0, 6).join('; ') || 'none'})`);
}

// Zoomed out, the middle half of a one-line row and of a narrow column takes the click, with
// no resize pointer over it, in print, web and draft view, and the lines still drag: a row's,
// a merged cell's (its last row grows), a nested table's own first row's top does not.
export async function checkZoomedTable({ page, check }) {
  const p = (t) => ({ type: 'paragraph', ...(t ? { content: [{ type: 'text', text: t }] } : {}) });
  const cell = (w, content, attrs = {}) => ({ type: 'tableCell', attrs: { colwidth: [w], ...attrs }, content });
  const rows = Array.from({ length: 12 }, (_, r) => ({ type: 'tableRow', content: [
    cell(300, [p('')]),
    // Rows 8 and 9 share their second cell; row 11 holds a table.
    ...(r === 9 ? [] : [cell(4700, r === 11 ? [{ type: 'table', content: [0, 1].map((i) => ({ type: 'tableRow', content: [cell(1, [p(`n${i}`)])] })) }] : [p(`b${r}`)], r === 8 ? { rowspan: 2 } : {})]),
    cell(4700, [p(`c${r}`)]),
  ] }));
  const doc = { type: 'doc', content: [p('Intro'), { type: 'table', content: rows }, p('After')] };
  const load = async () => {
    await page.mouse.move(5, 5);
    await page.evaluate((d) => {
      document.querySelector('.tiptap').editor.chain().setContent(d).setTextSelection(3).run();
      document.querySelector('.editor').scrollTop = 0;
    }, doc);
    await page.waitForTimeout(200);
  };
  const zoom = (z) => page.evaluate((z) => {
    const range = document.querySelector('.statusbar input[type=range]');
    range.value = z;
    for (const type of ['input', 'change']) range.dispatchEvent(new Event(type, { bubbles: true }));
  }, String(z));
  const box = (at, nested = false) => page.evaluate(([row, col, nested]) => {
    const own = (t) => [...t.querySelectorAll(':scope > tbody > tr')];
    const tr = own(document.querySelector('.tiptap table'))[row];
    const r = (nested ? own(tr.querySelector('table'))[0].children[0] : tr.children[col]).getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }, [...at, nested]);
  // The pointer the editor shows, and the row and column of the caret a click there leaves.
  // Each stands over 10 px from the last, or the third would be a triple click.
  const press = async (x, y) => {
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.setTextSelection(3));
    await page.mouse.move(x, y);
    const drags = await page.evaluate(() => /resize-cursor/.test(document.querySelector('.tiptap').className) || /table-select/.test(document.documentElement.className));
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(30);
    return `${await page.evaluate(() => {
      const { $head, $anchorCell } = document.querySelector('.tiptap').editor.state.selection;
      return !$anchorCell && $head.depth > 2 ? `${$head.index(1)}/${$head.index(2)}` : 'outside';
    })}${drags ? ' with a drag pointer' : ''}`;
  };
  const drag = async (x, y, dx, dy) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const k of [0.5, 1]) await page.mouse.move(x + dx * k, y + dy * k);
    await page.mouse.up();
    await page.waitForTimeout(80);
    return page.evaluate(() => {
      const grown = [];
      document.querySelector('.tiptap').editor.state.doc.descendants((n, _pos, parent, i) => { if (n.type.name === 'tableRow' && n.attrs.rowHeight) grown.push(parent.childCount > 2 ? i : `nested ${i}`); });
      return `rows ${grown.join()}`;
    });
  };
  // The whole px of a span's middle half: the pointer's coordinates are whole ones.
  const middle = (from, to) => Array.from({ length: Math.ceil(to - from) + 1 }, (_, i) => Math.floor(from) + i)
    .filter((v) => v - from > (to - from) / 4 && to - v > (to - from) / 4);
  // Chromium finds the cell at a fraction of a px and reports the whole one, above the table.
  const topPx = (top) => (page.context().browser().browserType().name() === 'chromium' ? top + 0.3 : Math.ceil(top));
  const bad = [];
  let clicks = 0;
  const same = (what, got, want) => { if (got !== want) bad.push(`${what}: ${got}, not ${want}`); };
  for (const mode of ['print', 'web', 'draft']) for (const z of [50, 30]) {
    await page.click('#ribbon-tab-view');
    await page.click(`[data-cmd="view-${mode}"]`);
    await zoom(z);
    await page.waitForTimeout(400);
    await load();
    const at = `${mode} ${z} %`;
    for (const row of [0, 5]) {
      const b = await box([row, 1]);
      for (const y of middle(b.top, b.bottom)) { clicks++; same(`${at} row ${row} at ${(y - b.top).toFixed(1)} of ${(b.bottom - b.top).toFixed(1)}`, await press(Math.round(b.left + 60) + 15 * (clicks % 2), y), `${row}/1`); }
    }
    const first = await box([0, 1]);
    clicks++;
    same(`${at} top px of the first row`, await press(Math.round(first.left + 45), topPx(first.top)), '0/1');
    const narrow = await box([5, 0]);
    const mid = (b) => Math.round((b.top + b.bottom) / 2);
    const other = await box([2, 0]);
    for (const x of middle(narrow.left, narrow.right)) {
      clicks++;
      const [row, b] = clicks % 2 ? [5, narrow] : [2, other];
      same(`${at} column at ${(x - b.left).toFixed(1)} of ${(b.right - b.left).toFixed(1)}`, await press(x, mid(b)), `${row}/0`);
    }
    const line = await box([5, 1]);
    same(`${at} drag of row 5's line`, await drag(Math.round(line.left + 60), Math.round(line.bottom), 0, 15), 'rows 5');
    await load();
    const merged = await box([8, 1]);
    same(`${at} drag of the merged cell's line`, await drag(Math.round(merged.left + 60), Math.round(merged.bottom), 0, 15), 'rows 9');
    await load();
    const nested = await box([11, 1], true);
    same(`${at} drag of the nested table's top`, await drag(Math.round(nested.left + 20), Math.ceil(nested.top), 0, 15), 'rows ');
    await load();
    await drag(Math.round(narrow.right), mid(narrow), 25, 0);
    const wider = await box([5, 0]);
    if (!(wider.right - wider.left > narrow.right - narrow.left + 15)) bad.push(`${at} drag of the column's line: ${narrow.right - narrow.left} to ${wider.right - wider.left}`);
  }
  await zoom(100);
  await page.click('#ribbon-tab-view');
  await page.click('[data-cmd="view-print"]');
  await page.waitForTimeout(400);
  check(!bad.length, `zoomed out, the middle half of a one-line row and a narrow column takes the click and their lines still drag, in print, web and draft view (${clicks} clicks; ${bad.length} wrong: ${bad.slice(0, 6).join('; ') || 'none'})`);
}
