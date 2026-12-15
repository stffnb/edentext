// A command that puts the caret where only the next pagination pass places it (a footnote
// at its page's foot, an endnote, the way back to an anchor) shows the caret once the pass
// has run: its rectangle lies in the scroller's visible area without a key typed.
import { settle } from '../browser.mjs';

const lorem = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ';
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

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
  const zone = await tab.evaluate(() => {
    const el = document.activeElement?.closest('.hf-zone');
    const z = el?.getBoundingClientRect();
    const s = document.querySelector('.tiptap').closest('.editor').getBoundingClientRect();
    return { ok: !!z && z.bottom > s.top && z.top < s.bottom, at: z ? `${Math.round(z.top)}..${Math.round(z.bottom)}` : 'none', view: `${Math.round(s.top)}..${Math.round(s.bottom)}` };
  });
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
  const marker = (n, put) => tab.evaluate(([n, put]) => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let at = null;
    ed.state.doc.descendants((p, off) => { if (at === null && p.isTextblock && p.textContent.startsWith(`P${n} `)) at = off + 1; return at === null; });
    const sc = ed.view.dom.closest('.editor');
    const top = sc.getBoundingClientRect().top;
    const bar = sc.querySelector(':scope > [data-sticky-top]');
    if (put !== null) sc.scrollTop += ed.view.coordsAtPos(at).top - (bar ? bar.getBoundingClientRect().bottom : top) - put;
    return Math.round(ed.view.coordsAtPos(at).top - top);
  }, [n, put]);
  const caretHome = () => tab.evaluate(() => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    ed.commands.focus();
    ed.commands.setTextSelection(3);
  });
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
  const setUp = async () => {
    await caretHome();
    await tab.waitForTimeout(300);
    await marker(22, 4);
    await tab.waitForTimeout(300);
    return marker(22, null);
  };
  const withUndo = async (label, change, undo = true) => {
    const was = await setUp();
    await change();
    await quiet();
    const changed = await marker(22, null);
    held(label, was, changed);
    // Columns are the text's own: their undo shows the caret, as any text undo does.
    if (!undo) return tab.keyboard.press(`${mod}+z`).then(quiet);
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
  await withUndo('columns for the document', () => layout('columns-2', 'columns'), false);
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

  // The header's distance, set in the header of the page below while it is open.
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
  held('the header distance', headed, await marker(22, null));
  await tab.keyboard.press('Escape');
  await quiet();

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

  if (size) await tab.setViewportSize(size);
}
