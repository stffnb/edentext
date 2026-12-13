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
