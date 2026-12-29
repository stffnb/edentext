// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A command that puts the caret where only the next pagination pass places it (a footnote
// at its page's foot, an endnote, the way back to an anchor) shows the caret once the pass
// has run: its rectangle lies in the scroller's visible area without a key typed.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { settle } from '../browser.mjs';
import { docx } from './docxPlaces.mjs';

const lorem = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ';
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

// A DOCX whose header, eight lines, reaches far below the page's top margin.
function letterhead() {
  const part = (text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const files = unzipSync(docx({ body: Array.from({ length: 60 }, (_, i) => part(`Body ${i + 1}`)).join('') }));
  const put = (name, from, to) => { files[name] = strToU8(strFromU8(files[name]).replace(from, `${to}$&`)); };
  const xml = strFromU8(files['word/document.xml']);
  files['word/header1.xml'] = strToU8(`${xml.slice(0, xml.indexOf('<w:body>')).replace('w:document', 'w:hdr')}${Array.from({ length: 8 }, (_, i) => part(`Head ${i + 1}`)).join('')}</w:hdr>`);
  put('[Content_Types].xml', '</Types>', '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>');
  put('word/_rels/document.xml.rels', '</Relationships>', '<Relationship Id="h1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>');
  put('word/document.xml', /<w:type w:val="continuous"\/>/, '<w:headerReference w:type="default" r:id="h1"/>');
  return Buffer.from(zipSync(files));
}

// The caret's rectangle against the visible part of its scroller, in viewport px.
const caretSeen = (tab) => tab.evaluate(() => {
  const view = document.querySelector('.tiptap').editor.view;
  const scroller = view.dom.closest('.editor');
  // An empty note has a rect only on its marker's side.
  const head = view.state.selection.head;
  const after = view.coordsAtPos(head, 1);
  const c = after.bottom > after.top ? after : view.coordsAtPos(head, -1);
  const s = scroller.getBoundingClientRect();
  return { ok: c.top >= s.top && c.bottom <= s.bottom && c.bottom > c.top, caret: Math.round(c.top), view: `${Math.round(s.top)}..${Math.round(s.bottom)}` };
});
// Long enough for the passes the command sets going: the caret has to be in view after
// them, not merely at some moment before them.
const waitSeen = async (tab) => {
  await tab.waitForTimeout(1500);
  return caretSeen(tab);
};
// The caret on page 2's first line, scrolled to the top of the window.
const toPageTwo = (tab) => tab.evaluate(() => {
  const ed = document.querySelector('.tiptap').editor;
  let at = null;
  ed.state.doc.forEach((n, off) => { if (at === null && n.textContent.startsWith('Second')) at = off + 1; });
  ed.chain().focus().setTextSelection(at).run();
  const scroller = ed.view.dom.closest('.editor');
  const top = ed.view.coordsAtPos(at).top - scroller.getBoundingClientRect().top;
  scroller.scrollTop += top - 20;
  return at;
});

export async function checkCaretReveal({ page: tab, check, mod }) {
  const size = tab.viewportSize();
  await tab.setViewportSize({ width: 1000, height: 560 });
  await tab.evaluate(() => localStorage.setItem('edentext-zoom', '150'));
  await tab.evaluate((d) => {
    localStorage.setItem('edentext-doc', JSON.stringify(d));
    sessionStorage.setItem('dom-staged-doc', JSON.stringify(d));
  }, { type: 'doc', content: [
    ...Array.from({ length: 8 }, (_, i) => para(`First ${i} ${lorem.repeat(3)}`)),
    { ...para(`Second page ${lorem.repeat(4)}`), attrs: { breakBefore: 'page' } },
    ...Array.from({ length: 8 }, (_, i) => para(`Then ${i} ${lorem.repeat(3)}`)),
  ] });
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
  await settle(tab);

  const cases = [
    ['a footnote by its key', async () => tab.keyboard.press(`${mod}+Alt+f`)],
    ['an endnote from the ribbon', async () => {
      await tab.click('[data-tab="references"]');
      await tab.click('button[data-cmd="endnote"]');
    }],
  ];
  for (const [label, insert] of cases) {
    await toPageTwo(tab);
    await tab.waitForTimeout(200);
    await insert();
    const seen = await waitSeen(tab);
    check(seen.ok, `after inserting ${label} far below its anchor the caret is in view (caret ${seen.caret}, view ${seen.view})`);
    // And back: the way to the anchor, then to the note again.
    await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.goToNoteAnchor());
    const back = await waitSeen(tab);
    check(back.ok, `going back from ${label} to its anchor shows the caret (caret ${back.caret}, view ${back.view})`);
    await tab.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      ed.commands.toggleNoteFocus();
    });
    const again = await waitSeen(tab);
    check(again.ok, `going from the anchor to ${label} shows the caret (caret ${again.caret}, view ${again.view})`);
  }

  // A page break at the top of page 2 sends the caret a page down.
  await toPageTwo(tab);
  await tab.waitForTimeout(200);
  await tab.keyboard.press(`${mod}+Enter`);
  const broken = await waitSeen(tab);
  check(broken.ok, `after a page break the caret on the next page is in view (caret ${broken.caret}, view ${broken.view})`);

  const zoneSeen = () => tab.evaluate(() => {
    const el = document.activeElement?.closest('.hf-zone');
    const z = el?.getBoundingClientRect();
    const s = document.querySelector('.tiptap').closest('.editor').getBoundingClientRect();
    return { ok: !!z && z.bottom > s.top && z.top < s.bottom, at: z ? `${Math.round(z.top)}..${Math.round(z.bottom)}` : 'none', view: `${Math.round(s.top)}..${Math.round(s.bottom)}` };
  });
  // The first page number at the foot opens a footer a screen below the caret.
  await toPageTwo(tab);
  await tab.waitForTimeout(300);
  await tab.click('[data-tab="insert"]');
  await tab.click('button[data-cmd="pageNumber"]');
  await tab.locator('.ribbon-menu').getByRole('button', { name: 'Center' }).last().click();
  await tab.waitForTimeout(1500);
  const foot = await zoneSeen();
  check(foot.ok, `a footer opened by putting a page number in it is scrolled into view (zone ${foot.at}, view ${foot.view})`);
  // Closed again, by the keyboard, its own bar or the ribbon, the caret it left is in view.
  const closers = {
    Escape: () => tab.keyboard.press('Escape'),
    'its bar': () => tab.click('.hf-bar-done'),
    'the ribbon': () => tab.locator('.ribbon [data-cmd="closeHf"]').click(),
  };
  for (const [label, close] of Object.entries(closers)) {
    if (label !== 'Escape') {
      await toPageTwo(tab);
      await tab.click('[data-tab="insert"]');
      await tab.click('button[data-cmd="footer"]');
      await tab.waitForTimeout(1500);
    }
    const before = await caretSeen(tab);
    await close();
    const after = await waitSeen(tab);
    check(!before.ok && after.ok, `closing a footer by ${label} shows the caret again (caret ${before.caret} → ${after.caret}, view ${after.view})`);
  }

  // A header opened from the ribbon is the caret's page's, at its top a screen above.
  await tab.evaluate(() => {
    const ed = document.querySelector('.tiptap').editor;
    let at = null;
    ed.state.doc.forEach((n, off) => { if (at === null && n.textContent.startsWith('Then 3')) at = off + 1; });
    ed.chain().focus().setTextSelection(at).run();
    const scroller = ed.view.dom.closest('.editor');
    scroller.scrollTop += ed.view.coordsAtPos(at).top - scroller.getBoundingClientRect().top - 100;
  });
  await tab.waitForTimeout(300);
  await tab.click('[data-tab="insert"]');
  await tab.click('button[data-cmd="header"]');
  await tab.waitForTimeout(1500);
  const zone = await zoneSeen();
  check(zone.ok, `a header opened from the ribbon is scrolled into view (zone ${zone.at}, view ${zone.view})`);
  await tab.keyboard.press('Escape');

  await tab.evaluate(() => localStorage.removeItem('edentext-zoom'));
  if (size) await tab.setViewportSize(size);
}

// The text being read stays where it is on screen while the layout changes around it: a
// marker paragraph scrolled to near the window's top, the caret pages above it, keeps its
// height through every page setup change, its undo and redo, a view, the ruler, the marks.
export async function checkScrollAnchor({ page: tab, check, mod }) {
  const size = tab.viewportSize();
  await tab.setViewportSize({ width: 1200, height: 800 });
  await tab.evaluate((d) => {
    localStorage.setItem('edentext-doc', JSON.stringify(d));
    sessionStorage.setItem('dom-staged-doc', JSON.stringify(d));
  }, { type: 'doc', content: Array.from({ length: 40 }, (_, i) => para(`P${i} ${lorem.repeat(3)}`)) });
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
  await settle(tab);

  // P<n>'s first line against the scroller's top; `put` scrolls it to that far below the
  // ruler, the first line in view.
  const marker = (n, put, on = tab) => on.evaluate(([n, put]) => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let at = null;
    ed.state.doc.descendants((p, off) => { if (at === null && p.isTextblock && p.textContent.startsWith(`P${n} `)) at = off + 1; return at === null; });
    const sc = ed.view.dom.closest('.editor');
    const top = sc.getBoundingClientRect().top;
    const bar = sc.querySelector(':scope > [data-sticky-top]');
    if (put !== null) sc.scrollTop += ed.view.coordsAtPos(at).top - (bar ? bar.getBoundingClientRect().bottom : top) - put;
    return Math.round(ed.view.coordsAtPos(at).top - top);
  }, [n, put]);
  // No scroll to the caret: TipTap's focus scrolls a frame later and the pass after it
  // shows the caret again (revealCaret.ts), which a busy WebKit ran after `marker` scrolled.
  // `para`: the caret that far into the paragraph starting with it, else on page 1.
  const caretHome = (para = null, into = 0) => tab.evaluate(([para, into]) => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let at = para ? null : 3;
    ed.state.doc.descendants((p, off) => { if (at === null && p.isTextblock && p.textContent.startsWith(para)) at = off + into; return at === null; });
    ed.commands.setTextSelection(at);
    ed.commands.focus(null, { scrollIntoView: false });
  }, [para, into]);
  const layout = async (item, menu) => {
    await tab.click('[data-tab="layout"]');
    await tab.click(`[data-cmd="${menu}"]`);
    await tab.click(`[data-cmd="${item}"]`);
  };
  const view = async (cmd) => {
    await tab.click('[data-tab="view"]');
    await tab.click(`[data-cmd="${cmd}"]`);
  };
  const quiet = () => tab.waitForTimeout(1500);
  const held = (label, a, b) => check(Math.abs(a - b) <= 3, `${label} keeps the text being read in place (marker ${a} → ${b})`);
  // Each change from a fresh place: the caret on page 1, P22 just below the window's top.
  // A pass still running from the step before may move it again: placed until it stays.
  const setUp = async (para, into) => {
    await caretHome(para, into);
    await tab.waitForTimeout(300);
    let now;
    for (let i = 0; i < 4; i++) {
      const placed = await marker(22, 4);
      await tab.waitForTimeout(300);
      now = await marker(22, null);
      if (Math.abs(now - placed) <= 1) break;
    }
    return now;
  };
  const withUndo = async (label, change, setUpAt = setUp) => {
    const was = await setUpAt();
    await change();
    await quiet();
    const changed = await marker(22, null);
    held(label, was, changed);
    await tab.keyboard.press(`${mod}+z`);
    await quiet();
    const undone = await marker(22, null);
    held(`undoing ${label}`, changed, undone);
    await tab.keyboard.press(`${mod}+Shift+z`);
    await quiet();
    held(`redoing ${label}`, undone, await marker(22, null));
    await tab.keyboard.press(`${mod}+z`);
    await quiet();
  };
  await withUndo('a margin preset', () => layout('margins-narrow', 'margins'));
  await withUndo('the orientation', () => layout('orientation-landscape', 'orientation'));
  await withUndo('the paper size', () => layout('pageSize-A5', 'pageSize'));
  await withUndo('columns for the document', () => layout('columns-2', 'columns'));
  await withUndo('a margin typed in', async () => {
    await tab.click('[data-tab="layout"]');
    await tab.click('[data-cmd="margins"]');
    await tab.locator('.margin-grid input').nth(1).fill('4');
    await tab.locator('.margin-grid input').nth(1).press('Enter');
    await tab.keyboard.press('Escape');
  });
  await withUndo('a ruler drag', async () => {
    const grip = await tab.locator('.ruler [role="slider"]').first().boundingBox();
    await tab.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await tab.mouse.down();
    await tab.mouse.move(grip.x + grip.width / 2 + 80, grip.y + grip.height / 2, { steps: 5 });
    await tab.mouse.up();
  });

  // The vertical ruler's margin handle on the page in view, the caret on that page.
  await withUndo('a vertical ruler drag', async () => {
    const grip = await tab.evaluate(() => {
      const sc = document.querySelector('.tiptap-host .tiptap').closest('.editor').getBoundingClientRect();
      const h = [...document.querySelectorAll('.vruler .handle')].map((e) => e.getBoundingClientRect())
        .find((r) => r.top > sc.top + 60 && r.bottom < sc.bottom - 60);
      return h && { x: h.x + h.width / 2, y: h.y + h.height / 2 };
    });
    check(!!grip, 'a vertical ruler handle is on screen');
    if (!grip) return;
    await tab.mouse.move(grip.x, grip.y);
    await tab.mouse.down();
    await tab.mouse.move(grip.x, grip.y - 40, { steps: 5 });
    await tab.mouse.up();
  }, () => setUp('P23 ', 1));

  // The header's distance: set in the header of the page below while it is open, and
  // from Insert ▸ Header & Footer options with every zone closed; each undone and redone.
  const undoRedo = async (label, was) => {
    await tab.keyboard.press(`${mod}+z`);
    await quiet();
    const undone = await marker(22, null);
    held(`undoing ${label}`, was, undone);
    await tab.keyboard.press(`${mod}+Shift+z`);
    await quiet();
    held(`redoing ${label}`, undone, await marker(22, null));
  };
  await setUp();
  await tab.evaluate(() => {
    const sc = document.querySelector('.tiptap-host .tiptap').closest('.editor').getBoundingClientRect();
    const zone = [...document.querySelectorAll('.hf-zone.hf-header')].find((z) => z.getBoundingClientRect().top > sc.top + 100);
    zone.setAttribute('data-probe', '');
  });
  await tab.locator('.hf-zone[data-probe]').dblclick();
  await tab.waitForSelector('.hf-active .tiptap');
  await tab.keyboard.type('Head');
  await quiet();
  const headed = await marker(22, null);
  await tab.click('[data-tab="headerFooter"]');
  await tab.locator('.hf-fields input').first().fill('2.5');
  await tab.locator('.hf-fields input').first().press('Tab');
  await quiet();
  const distanced = await marker(22, null);
  held('the header distance in an open header', headed, distanced);
  await undoRedo('the header distance in an open header', distanced);
  await tab.keyboard.press('Escape');
  await quiet();
  const closedWas = await setUp();
  await tab.click('[data-tab="insert"]');
  await tab.click('[data-cmd="hfOptions"]');
  await tab.locator('.num-row input').first().fill('3');
  await tab.locator('.num-row input').first().press('Tab');
  await tab.keyboard.press('Escape');
  await quiet();
  const closed = await marker(22, null);
  held('the header distance with the zones closed', closedWas, closed);
  await undoRedo('the header distance with the zones closed', closed);

  // Toggles that move the text with no step to undo: each there and back.
  const toggles = [
    ['draft view', () => view('view-draft'), () => view('view-print')],
    ['web view', () => view('view-web'), () => view('view-print')],
    ['the ruler', () => view('ruler'), () => view('ruler')],
    ['the formatting marks', () => tab.keyboard.press(`${mod}+F10`), () => tab.keyboard.press(`${mod}+F10`)],
  ];
  for (const [label, on, off] of toggles) {
    const was = await setUp();
    await on();
    await quiet();
    const shown = await marker(22, null);
    held(`switching to ${label}`, was, shown);
    await off();
    await quiet();
    held(`switching back from ${label}`, shown, await marker(22, null));
  }

  // The keys back in the text with the caret left alone: a dialog open for more than a second
  // (WebKit scrolled to the caret as it closed), Escape in the ribbon's boxes, a field update.
  const escape = () => tab.keyboard.press('Escape');
  await tab.click('[data-tab="home"]');
  const ways = [
    // Opened with the focus still in the text, as a shortcut does: the browser returns it.
    ['a dialog closed', async () => {
      await tab.evaluate(() => document.querySelector('.statusbar [data-cmd="goToPage"]').click());
      await tab.waitForSelector('dialog[open]');
      await quiet();
      await escape();
    }],
    ['Escape in the command search', async () => {
      await tab.click('.cmd-search input');
      await tab.keyboard.type('caption');
      await escape();
    }],
    ['Escape in the font box', async () => { await tab.click('.rb-combo-input >> nth=0'); await escape(); }],
    ['updating the fields', async () => { await tab.click('[data-tab="references"]'); await tab.click('.ribbon-body [data-cmd="updateFields"]'); }],
  ];
  for (const [label, act] of ways) {
    const was = await setUp();
    await act();
    await quiet();
    held(label, was, await marker(22, null));
    check(await tab.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.view.hasFocus()), `${label} gives the keys back to the text`);
  }

  // A zoom step keeps the window's top in the page, the marker scaled below it.
  const was = await setUp();
  await view('zoomIn');
  await quiet();
  const zoomed = await marker(22, null);
  check(Math.abs(zoomed - was * 1.1) <= 4, `a zoom step keeps the text being read in place (marker ${was} → ${zoomed} at 110%)`);
  await view('zoomReset');
  await quiet();

  // What should scroll still does: undoing typing pages above shows it.
  await caretHome();
  await tab.keyboard.type('xy');
  await quiet();
  await marker(22, 4);
  await tab.waitForTimeout(300);
  await tab.keyboard.press(`${mod}+z`);
  await quiet();
  const typed = await caretSeen(tab);
  check(typed.ok, `undoing typing out of view still shows it (caret ${typed.caret}, view ${typed.view})`);

  // Jumps still land where they go: the anchor takes their scroll as the new place.
  const shown = (n) => tab.evaluate((n) => {
    const p = [...document.querySelectorAll('.tiptap-host .tiptap > p')].find((el) => el.textContent.startsWith(`P${n} `));
    const r = p.getBoundingClientRect(), s = p.closest('.editor').getBoundingClientRect();
    return r.top < s.bottom && r.bottom > s.top;
  }, n);
  await caretHome();
  await tab.keyboard.press(`${mod}+f`);
  await tab.locator('.find-bar input').first().fill('P35 ');
  await tab.locator('.find-bar input').first().press('Enter');
  await quiet();
  check(await shown(35), 'find shows a match pages below');
  await tab.keyboard.press('Escape');
  await tab.click('.statusbar [data-cmd="goToPage"]');
  await tab.locator('dialog[open] input').fill('1');
  await tab.locator('dialog[open] input').press('Enter');
  await quiet();
  check(await shown(0), 'go to page shows the page');
  // The caret on the window's last line: arrow keys and typing take the page along.
  await tab.evaluate(() => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let at = null;
    ed.state.doc.descendants((p, off) => { if (at === null && p.isTextblock && p.textContent.startsWith('P12 ')) at = off + 3; return at === null; });
    ed.commands.setTextSelection(at);
    ed.commands.focus(null, { scrollIntoView: false });
    const sc = ed.view.dom.closest('.editor');
    sc.scrollTop += ed.view.coordsAtPos(at).bottom - sc.getBoundingClientRect().bottom + 4;
  });
  await tab.waitForTimeout(300);
  for (let i = 0; i < 4; i++) await tab.keyboard.press('ArrowDown');
  await quiet();
  const arrowed = await caretSeen(tab);
  check(arrowed.ok, `arrow keys past the window's bottom show the caret (caret ${arrowed.caret}, view ${arrowed.view})`);
  await tab.keyboard.press('Enter');
  await tab.keyboard.press('Enter');
  await tab.keyboard.type('typed at the edge');
  await quiet();
  const edged = await caretSeen(tab);
  check(edged.ok, `typing at the window's bottom shows the caret (caret ${edged.caret}, view ${edged.view})`);
  await tab.keyboard.press(`${mod}+z`);
  await quiet();

  // Split view: a layout change made in one pane keeps the reading line of both.
  await caretHome();
  await view('splitView');
  await quiet();
  const panes = (put) => tab.evaluate((put) => [...document.querySelectorAll('.editor-panes > .editor')].map((sc, i) => {
    const p = [...sc.querySelectorAll('.tiptap > p')].find((el) => el.textContent.startsWith(`P${i ? 30 : 22} `));
    const bar = sc.querySelector(':scope > [data-sticky-top]');
    if (put) sc.scrollTop += p.getBoundingClientRect().top - (bar ? bar.getBoundingClientRect().bottom : sc.getBoundingClientRect().top) - 4;
    return Math.round(p.getBoundingClientRect().top - sc.getBoundingClientRect().top);
  }), put);
  await panes(true);
  await tab.waitForTimeout(300);
  const split = await panes(false);
  await layout('margins-narrow', 'margins');
  await quiet();
  const splitNarrow = await panes(false);
  await tab.keyboard.press(`${mod}+z`);
  await quiet();
  const splitBack = await panes(false);
  check(split.length === 2 && [splitNarrow, splitBack].every((s) => s.every((y, i) => Math.abs(y - split[i]) <= 3)),
    `a margin change in split view and its undo keep both panes' reading lines (${JSON.stringify([split, splitNarrow, splitBack])})`);
  await view('splitView');
  await quiet();

  // A section's columns changed with the caret in it, pages above the text being read.
  const staged = (d) => tab.evaluate((d) => {
    localStorage.setItem('edentext-doc', JSON.stringify(d));
    sessionStorage.setItem('dom-staged-doc', JSON.stringify(d));
  }, d);
  const lines = (from, to, marks) => Array.from({ length: to - from }, (_, k) => {
    const p = para(`P${from + k} ${lorem.repeat(3)}`);
    if (marks) p.content[0].marks = marks;
    return p;
  });
  await staged({ type: 'doc', content: [...lines(0, 2), { type: 'columns', attrs: { count: 2 }, content: lines(2, 6) }, ...lines(6, 40)] });
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
  await settle(tab);
  await withUndo('a section\'s column count', () => layout('columns-3', 'columns'), () => setUp('P3 ', 3));

  // A font the text above uses arriving after the first paint: the reading line stays. A
  // context of its own, as the renderer keeps a face it once loaded across reloads.
  const lateContext = await tab.context().browser().newContext({ viewport: { width: 1200, height: 800 }, locale: 'en-US', serviceWorkers: 'block' });
  const late = await lateContext.newPage();
  await late.goto(tab.url(), { waitUntil: 'load' });
  await late.evaluate((d) => localStorage.setItem('edentext-doc', JSON.stringify(d)),
    { type: 'doc', content: [...lines(0, 22, [{ type: 'textStyle', attrs: { fontFamily: 'Calibri' } }]), ...lines(22, 40)] });
  let fetched = 0;
  await late.route('**/Carlito-*', async (r) => { fetched++; await new Promise((ok) => setTimeout(ok, 5000)); await r.continue().catch(() => {}); });
  await late.reload({ waitUntil: 'domcontentloaded' });
  await late.waitForSelector('.tiptap');
  await late.waitForTimeout(800);
  const calibri = () => late.evaluate(() => [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'Calibri' && f.weight === '400' && f.style === 'normal').map((f) => f.status));
  const early = (await calibri()).some((s) => s !== 'loaded');
  await marker(22, 4, late);
  await late.waitForTimeout(300);
  const unfonted = await marker(22, null, late);
  await late.waitForFunction(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Calibri' && f.status === 'loaded'), null, { timeout: 20_000 }).catch(() => {});
  await late.waitForTimeout(1500);
  if (fetched && early) held('a font arriving after the first paint', unfonted, await marker(22, null, late));
  else console.log(`  (late font not exercised: ${fetched ? `loaded before the check, ${await calibri()}` : 'a local Calibri or Carlito'})`);
  await lateContext.close();

  // The first file opened in a fresh window, its header taller than the top margin: the text
  // moves down as the header is laid out, the top of the page stays in view.
  const first = await tab.context().browser().newContext({ viewport: { width: 1200, height: 800 }, locale: 'en-US', serviceWorkers: 'block' });
  const fresh = await first.newPage();
  await fresh.goto(tab.url(), { waitUntil: 'load' });
  await fresh.waitForSelector('.tiptap');
  await fresh.waitForTimeout(1500);
  const opened = [];
  for (let i = 0; i < 2; i++) {
    await fresh.setInputFiles('input.file-input[accept*=".odt"]', { name: 'letterhead.docx', mimeType: 'application/octet-stream', buffer: letterhead() });
    await fresh.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.textContent.includes('Body 1'));
    await fresh.waitForTimeout(2000);
    opened.push(await fresh.evaluate(() => document.querySelector('.editor').scrollTop));
  }
  check(opened.every((y) => y === 0), `a file with a tall header opens at the top of its page, the first and the second time (scrolled ${opened})`);
  await first.close();

  if (size) await tab.setViewportSize(size);
}
