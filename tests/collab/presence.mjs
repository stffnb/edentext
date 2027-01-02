// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Who is in a session and where: a name asked once on starting or joining (none makes a
// guest, numbered alike everywhere), colours that differ and hold, the circles in the status
// bar, going to and following someone's caret or zone, lines on who came or went, the caret
// in a part someone else deletes, an open header, a comment's box and a dialog there, and `@Name` in a comment reaching the one named. Real relay
// and dev server; any engine (BROWSER).
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { MOD, checker, collectErrors, devServer, openApp, until, answerUnsaved } from '../browser.mjs';
import { startRelay } from '../../relay/server.mjs';

const PORT = +(process.env.PRESENCE_PORT ?? 4984);
const RELAY_PORT = +(process.env.PRESENCE_RELAY_PORT ?? 4985);
process.env.RELAY_PORT = String(RELAY_PORT);
const { check, failures } = checker();
const relay = await startRelay({ port: RELAY_PORT });
const server = await devServer(PORT);
const { browser, page: a, pageErrors } = await openApp(PORT);
const URL0 = `http://localhost:${PORT}/`;

async function client(name) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  if (name) await ctx.addInitScript((n) => { if (!localStorage.getItem('edentext-user-name')) localStorage.setItem('edentext-user-name', n); }, name);
  const page = await ctx.newPage();
  collectErrors(page, pageErrors, `${name || 'guest'}: `);
  page.on('dialog', (d) => d.accept().catch(() => {}));
  await answerUnsaved(page);
  return page;
}
const ED = '.tiptap-host .tiptap';
const ready = (page) => page.waitForFunction((q) => document.querySelector(q)?.editor, ED, { timeout: 30_000 });
const live = (page) => page.waitForFunction(() => window.__collab?.view()?.status === 'live', null, { timeout: 20_000 });
const mod = (page, url, fn, arg) => page.evaluate(async ([u, f, x]) => (0, eval)(f)(await import(u), x), [url, fn.toString(), arg]);
const APP = '/src/lib/collab/appSession.svelte.ts';
const PRES = '/src/lib/collab/presence.svelte.ts';
// Everyone a client lists, by relay id, and itself.
const listed = (page) => page.evaluate(async (u) => {
  const v = window.__collab.view();
  const self = { id: window.__collab.session.me, color: (await import(u)).collabColor() };
  return { self, others: [...v.peers.map((p) => ({ id: p.peer, name: p.name, color: p.color })), ...v.readers.map((r) => ({ id: r.id, name: r.name, color: r.color, reader: true }))] };
}, APP);
const circles = (page) => page.evaluate(() => [...document.querySelectorAll('.collab-people .person')].map((b) => `${b.dataset.person ?? 'more'}:${b.textContent}:${b.getAttribute('aria-label')}`));
const news = (page) => page.evaluate(() => [...document.querySelectorAll('.collab-news [data-news]')].map((n) => `${n.dataset.news}:${n.textContent}`));
const sent = (page) => page.evaluate(() => [0, 1, 12, 13].map((k) => window.__collab.session.stats.sent[k]).join());
// Whether `sel` is inside the page view of the editor.
const inView = (page, sel) => page.evaluate((q) => {
  const el = document.querySelector(q);
  const box = document.querySelector('.editor')?.getBoundingClientRect();
  if (!el || !box) return false;
  const r = el.getBoundingClientRect();
  return r.top >= box.top && r.bottom <= box.bottom;
}, sel);
// Puts the caret into paragraph `n` of the long document.
const caretAt = (page, n) => page.evaluate(([q, n]) => {
  const ed = document.querySelector(q).editor;
  let at = 1;
  ed.state.doc.forEach((node, pos, i) => { if (i === n) at = pos + 2; });
  ed.commands.focus(null, { scrollIntoView: false });
  ed.commands.setTextSelection(at);
}, [ED, n]);
// Whether the caret `sel` is drawn on paragraph `n`, so a client has heard where its writer went.
const caretOn = (page, sel, n) => page.evaluate(([q, s, n]) => {
  const ed = document.querySelector(q).editor;
  let p = null;
  ed.state.doc.forEach((node, pos, i) => { if (i === n) p = ed.view.nodeDOM(pos); });
  const c = document.querySelector(s);
  if (!c || c.hidden || !p) return false;
  const [cr, pr] = [c.getBoundingClientRect(), p.getBoundingClientRect()];
  return cr.top < pr.bottom && cr.bottom > pr.top;
}, [ED, sel, n]);
const selection = (page) => page.evaluate((q) => { const s = document.querySelector(q).editor.state.selection; return `${s.from}-${s.to}`; }, ED);

try {
  // A starts without a name: the dialog asks once, and left empty A is a guest.
  await a.goto(URL0, { waitUntil: 'load' });
  await a.evaluate(() => localStorage.clear());
  await a.reload({ waitUntil: 'load' });
  await ready(a);
  await a.evaluate((q) => document.querySelector(q).editor.commands.setContent({ type: 'doc', content: Array.from({ length: 420 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `Line ${i} of a long document` }] })) }), ED);
  await a.waitForTimeout(1500);
  // Settings ▸ Collaboration can take both ways in away; on, the strip's Share button starts one.
  const ways = async () => {
    await a.click('.ribbon-tab-file');
    const n = `${await a.locator('.ribbon [data-cmd="share"]').count()}${await a.locator('.ribbon [data-cmd="collab"]').count()}`;
    await a.keyboard.press('Escape');
    return n;
  };
  const offer = (on) => mod(a, '/src/lib/storage/collab.svelte.ts', (m, x) => m.setCollabSettings({ offer: x }), on);
  await offer(false); const waysOff = await ways();
  await offer(true); const waysOn = await ways();
  check(waysOff === '00' && waysOn === '11', `switched off, neither the Share button nor File ▸ Collaborate is offered (${waysOff}, ${waysOn})`);
  await a.click('.ribbon [data-cmd="share"]');
  const askedA = await a.isVisible('dialog[open] [data-field="collabName"]');
  await a.click('dialog[open] [data-cmd="collabStart"]');
  await live(a);
  const link = await a.getAttribute('dialog[open] [data-link="edit"] [data-url]', 'data-url');
  const viewLink = await a.getAttribute('dialog[open] [data-link="view"] [data-url]', 'data-url');
  await a.click('dialog[open] .actions .primary');
  const cue = (page) => page.evaluate(() => !!document.querySelector('.statusbar .session-group.cue .session-cue'));
  const cuedA = await cue(a);

  const b = await client('Ben');
  await b.goto(link, { waitUntil: 'load' });
  await ready(b);
  await live(b);
  const cuedB = await cue(b);
  await b.click('.statusbar .session-group .collab-btn');
  await b.keyboard.press('Escape');
  check(cuedA && cuedB && !(await cue(b)), `the session's status-bar group points itself out to the starter and a joiner, until clicked (${cuedA}, ${cuedB})`);
  const askedB = await b.isVisible('dialog[open] [data-cmd="collabJoin"]');
  await caretAt(a, 3);
  // Past SETTLE_MS (3000) A's session counts the guest as new; shorter loses the guest's line.
  await a.waitForTimeout(3500);
  // A slow runner still shows Ben's line here; it must be gone before the guest comes.
  await a.waitForSelector('.collab-news [data-news="came"]', { state: 'detached', timeout: 20_000 }).catch(() => {});

  const c = await client('');
  await c.goto(link, { waitUntil: 'load' });
  await ready(c);
  await c.waitForSelector('dialog[open] [data-cmd="collabJoin"]', { timeout: 20_000 });
  await c.click('dialog[open] [data-cmd="collabJoin"]');
  await live(c);
  const cameA = await a.waitForSelector('.collab-news [data-news="came"]:has-text("Guest")', { timeout: 10_000 }).then(() => news(a), () => []);
  const focusA = await a.evaluate(() => !!document.activeElement?.closest('.tiptap-host'));
  const guest = (l, id) => l.others.find((o) => o.id === id)?.name;
  const named = async () => {
    const [la, lb, lc] = [await listed(a), await listed(b), await listed(c)];
    return guest(lb, la.self.id) && guest(lb, lc.self.id) && guest(la, lc.self.id) && guest(lc, la.self.id);
  };
  await until(named, 15_000);
  const [la, lb, lc] = [await listed(a), await listed(b), await listed(c)];
  check(askedA && !askedB && !(await c.isVisible('dialog[open] [data-cmd="collabJoin"]')),
    `without a name the dialog asks on starting and joining, once; with one it does not (${askedA}, ${askedB})`);
  check(/^Guest \d{3}$/.test(guest(lb, la.self.id)) && /^Guest \d{3}$/.test(guest(lb, lc.self.id)) && guest(lb, la.self.id) !== guest(lb, lc.self.id)
    && guest(la, lc.self.id) === guest(lb, lc.self.id) && guest(lc, la.self.id) === guest(lb, la.self.id),
    `two who skipped are guests, told apart and named alike everywhere (${guest(lb, la.self.id)}, ${guest(lb, lc.self.id)})`);
  check(cameA.length === 1 && /^came:Guest \d{3} joined$/.test(cameA[0]) && focusA && !(await news(c)).length,
    `one line says who came, none for oneself or those already there, and the focus stays in the text (${cameA}; ${focusA})`);

  // Ben reloads: nobody hears he went or came.
  await b.reload({ waitUntil: 'load' });
  await ready(b);
  await live(b);
  // Watched throughout: a "went" line would come after GRACE_MS (8000), a "came" one after
  // GROUP_MS (2500) and is gone NEWS_MS (6000) later, so a single look could miss it.
  const reload = [];
  for (const end = Date.now() + 11_000; Date.now() < end; await a.waitForTimeout(200)) reload.push(...(await news(a)).filter((n) => /Ben/.test(n) && !reload.includes(n)));
  check(!reload.length, `a reload says nothing (${reload})`);

  // A second Ben and Dora join at once: one line. Then Rhea reads along.
  const [d, f] = [await client('Ben'), await client('Dora')];
  await Promise.all([d.goto(link, { waitUntil: 'load' }), f.goto(link, { waitUntil: 'load' })]);
  await Promise.all([live(d), live(f)]);
  const both = await a.waitForSelector('.collab-news [data-news="came"]', { timeout: 10_000 }).then(() => news(a), () => []);
  check(both.length === 1 && /Ben and Dora joined|Dora and Ben joined/.test(both[0]), `two at once make one line (${both})`);
  await until(async () => (await circles(a)).length === 4);
  const four = await circles(a);
  const e = await client('Rhea');
  await e.goto(viewLink, { waitUntil: 'load' });
  await live(e);
  const reads = await a.waitForSelector('.collab-news [data-news="came"]:has-text("reading")', { timeout: 10_000 }).then(() => news(a), () => []);
  await until(async () => (await circles(a)).length === 5);
  const five = await circles(a);
  check(four.length === 4 && four.every((x) => x.startsWith('writer:')) && five.length === 5 && five[4].startsWith('more:+1') && reads.some((n) => /Rhea is reading along/.test(n)),
    `four others are four circles, a fifth makes "+1", a reader is told as reading along (${four.join(' | ')} → ${five.at(-1)}; ${reads})`);

  // Colours: six people, two named Ben, six colours, the same on every client.
  const all = [a, b, c, d, f, e];
  const colours = async () => {
    const lists = await Promise.all(all.map(listed));
    const by = new Map();
    let agree = true;
    for (const l of lists) for (const p of [l.self, ...l.others]) { if (by.has(p.id) && by.get(p.id) !== p.color) agree = false; by.set(p.id, p.color); }
    return { agree, by };
  };
  const c6 = await colours();
  check(c6.agree && c6.by.size === 6 && new Set(c6.by.values()).size === 6, `six people have six colours, alike on every client (${[...c6.by.values()]})`);
  await d.context().close();
  await until(async () => (await circles(a)).filter((x) => x.startsWith('writer:')).length === 3);
  all.splice(all.indexOf(d), 1);
  const c5b = await colours();
  check(c5b.agree && [...c5b.by].every(([id, col]) => c6.by.get(id) === col), `when one goes the others keep their colours (${[...c5b.by.values()]})`);
  const ring = await circles(a);
  check(ring.some((x) => x.startsWith('reader:') && /reading along/.test(x)) && ring.filter((x) => x.startsWith('writer:')).length === 3,
    `a reader shows as a ring, labelled as reading along (${ring.join(' | ')})`);

  // C names itself in the session through its own name tag (Escape keeps the old name and
  // the dialog): the others' circle, list and caret label follow.
  await c.click('.collab-btn');
  const tagged = () => c.textContent('dialog[open] [data-cmd="collabRename"] .who');
  const before = await tagged();
  await c.click('dialog[open] [data-cmd="collabRename"]');
  await c.fill('dialog[open] [data-field="collabName"]', 'Zed');
  await c.press('dialog[open] [data-field="collabName"]', 'Escape');
  const escaped = await c.isVisible('dialog[open]') && await tagged() === before;
  await c.click('dialog[open] [data-cmd="collabRename"]');
  await c.fill('dialog[open] [data-field="collabName"]', 'Cleo');
  await c.press('dialog[open] [data-field="collabName"]', 'Enter');
  const entered = await tagged();
  await c.click('dialog[open] .actions .primary');
  await caretAt(c, 1);
  const cleoNow = async () => ({ circle: (await circles(a)).some((x) => /^writer:C:Cleo/.test(x)), list: (await listed(b)).others.some((o) => o.name === 'Cleo'),
    caret: await b.evaluate(() => [...document.querySelectorAll('.ProseMirror-yjs-cursor > div')].some((x) => x.textContent === 'Cleo')) });
  await until(async () => Object.values(await cleoNow()).every(Boolean));
  const cleo = { circle: (await circles(a)).some((x) => /^writer:C:Cleo/.test(x)), list: (await listed(b)).others.some((o) => o.name === 'Cleo'),
    caret: await b.evaluate(() => [...document.querySelectorAll('.ProseMirror-yjs-cursor > div')].some((x) => x.textContent === 'Cleo')) };
  check(escaped && entered === 'Cleo' && cleo.circle && cleo.list && cleo.caret, `a name typed on one's own tag reaches the circle, the list and the caret label, Escape there keeps the old one and the dialog (${escaped}, ${entered}, ${JSON.stringify(cleo)})`);

  // Cleo's name fades once she rests, and shows again as soon as she moves; the bar stays.
  const label = (page) => page.evaluate(() => {
    const c = [...document.querySelectorAll('.tiptap-host .ProseMirror-yjs-cursor')].find((x) => x.textContent === 'Cleo');
    return c ? `${c.classList.contains('idle') ? 'idle' : 'shown'}:${c.hidden ? 'gone' : 'bar'}` : 'none';
  });
  const fresh = await label(b);
  // IDLE_MS (3000) in carets.ts fades the name.
  await until(async () => await label(b) === 'idle:bar');
  const rested = await label(b);
  await caretAt(c, 3);
  await until(async () => await label(b) === 'shown:bar', 5000);
  check([fresh, rested, await label(b)].join() === 'shown:bar,idle:bar,shown:bar', `a caret's name fades once its writer rests and returns when they move (${fresh}, ${rested}, ${await label(b)})`);

  // Going to Ben on page five: his caret shows, A's selection and the doc stay as they were.
  const benId = await b.evaluate(() => window.__collab.session.awareness.clientID);
  const caretSel = `.tiptap-host .ProseMirror-yjs-cursor[data-client="${benId}"]`;
  await caretAt(b, 230);
  await until(() => caretOn(a, caretSel, 230));
  const [selA, sentA] = [await selection(a), await sent(a)];
  const hiddenBefore = !(await inView(a, caretSel));
  await a.click('.collab-people .person[aria-label^="Ben"]');
  await until(() => inView(a, caretSel));
  check(hiddenBefore && await inView(a, caretSel) && await selection(a) === selA && await sent(a) === sentA && await a.isVisible('.collab-people .menu'),
    `a click on Ben's circle shows his caret on page five, offers to follow, and leaves A's selection and the doc alone (${hiddenBefore}, ${selA})`);
  await a.keyboard.press('Escape');

  // Ben in the header: the jump goes to the header on his page.
  await b.evaluate(() => document.querySelector('.editor').scrollTo(0, 0));
  await b.locator('.hf-layer .hf-zone.hf-header:not(.hf-active)').first().dblclick({ timeout: 5000 });
  await until(async () => (await circles(a)).some((x) => /:Ben/.test(x) && /in the header/.test(x)));
  await a.evaluate(() => document.querySelector('.editor').scrollTo(0, 99999));
  await a.waitForTimeout(400); // the zone out of view, so the jump has somewhere to go
  const zoneLabel = (await circles(a)).find((x) => /:Ben/.test(x)) ?? '';
  await a.click('.collab-people .person[aria-label^="Ben"]');
  await until(() => inView(a, `[data-zone-peer="${benId}"]`));
  check(/in the header/.test(zoneLabel) && await inView(a, `[data-zone-peer="${benId}"]`), `with Ben in the header the circle says so and the jump goes there (${zoneLabel})`);
  await a.keyboard.press('Escape');
  await b.keyboard.press('Escape');
  await b.waitForTimeout(600);

  // A follows Ben over three pages, then scrolls and stops following; Rhea follows too.
  await caretAt(b, 100);
  await until(() => caretOn(a, caretSel, 100));
  await a.click('.collab-people .person[aria-label^="Ben"]');
  await a.click('.collab-people [data-cmd="collabFollow"]');
  const followed = [];
  for (const n of [160, 210, 260]) {
    await caretAt(b, n);
    await until(async () => await caretOn(a, caretSel, n) && await inView(a, caretSel));
    followed.push(await inView(a, caretSel));
  }
  const marked = await a.isVisible('.collab-people .person.followed');
  const q0 = await sent(a);
  // Following for a while must send nothing: a fixed span on purpose.
  await a.waitForTimeout(4000);
  const q1 = await sent(a);
  await a.mouse.move(600, 500);
  await a.mouse.wheel(0, 400);
  await until(async () => await mod(a, PRES, (m) => m.following()) === null, 5000);
  const stopped = await mod(a, PRES, (m) => m.following());
  check(followed.every(Boolean) && marked && stopped === null && q0 === q1,
    `following keeps Ben's caret in view over three pages, marks his circle, sends nothing, and ends on A's own scroll (${followed}, ${marked}, ${stopped}, ${q0} → ${q1})`);
  await e.click('.collab-people .person[aria-label^="Ben"]');
  await e.click('.collab-people [data-cmd="collabFollow"]');
  await caretAt(b, 40);
  await until(async () => await caretOn(e, caretSel, 40) && await inView(e, caretSel));
  check(await inView(e, caretSel), 'a reader can go to and follow a writer');

  // `@Ben` in A's comment: Ben gets a notice, the card marked and a count; Cleo nothing.
  await a.evaluate((q) => { const ed = document.querySelector(q).editor; ed.commands.setTextSelection({ from: 3, to: 9 }); ed.commands.startCommentDraft(); }, ED);
  await a.locator('textarea[aria-label="Comment on the selected text:"]').first().focus({ timeout: 5000 });
  await a.keyboard.type('Please @Be');
  const offered = await a.locator('.mention-list').textContent({ timeout: 3000 }).catch(() => '');
  await a.keyboard.press('Enter');
  await a.keyboard.type('check this');
  const typed = await a.evaluate(() => document.activeElement.value);
  await a.locator('button.primary', { hasText: 'Add' }).first().click();
  const told = await b.waitForSelector('.collab-news [data-news="mention"]', { timeout: 10_000 }).then(() => true, () => false);
  const benNow = () => b.evaluate(async () => ({ unseen: (await import('/src/lib/collab/mentions.svelte.ts')).unseenMentions().length, marked: !!document.querySelector('.mentioned') }));
  await until(async () => { const x = await benNow(); return x.unseen === 1 && x.marked; });
  const benSide = await benNow();
  const cleoSide = await c.evaluate(async () => (await import('/src/lib/collab/mentions.svelte.ts')).unseenMentions().length + document.querySelectorAll('.collab-news [data-news="mention"]').length);
  await b.click('.collab-news [data-news="mention"]');
  await until(() => b.evaluate(async () => !(await import('/src/lib/collab/mentions.svelte.ts')).unseenMentions().length), 5000);
  const went = await b.evaluate(async (q) => ({ sel: document.querySelector(q).editor.state.selection.from, unseen: (await import('/src/lib/collab/mentions.svelte.ts')).unseenMentions().length }), ED);
  check(/@Ben/.test(offered) && typed === 'Please @Ben check this' && told && benSide.unseen === 1 && benSide.marked && cleoSide === 0 && went.unseen === 0 && went.sel >= 3 && went.sel <= 9,
    `@ offers the people here, Enter takes one; Ben is told, his card marked, the notice leads to it; Cleo hears nothing (${offered}; "${typed}"; ${JSON.stringify({ told, benSide, cleoSide, went })})`);
  const ai = await mod(a, '/src/lib/ai/tools.ts', (m) => [m.mentionsAi('@AI fix'), m.mentionsAi('@Ben fix'), m.mentions('@ben, look', ['Ben'])].join());
  check(ai === 'true,false,true', `the assistant's @ is as before, and a name is found in any case (${ai})`);
  await a.evaluate(() => { window.showSaveFilePicker = undefined; });
  await a.click('.ribbon-tab-file');
  const [file] = await Promise.all([
    a.waitForEvent('download', { timeout: 30_000 }),
    a.locator('.ribbon-menu [data-cmd="saveAs"]').click()
      .then(() => a.locator('dialog[open] [data-format="odt"]').click({ timeout: 2_000 }).then(() => a.locator('dialog[open] [data-save]').click({ timeout: 2_000 }))),
  ]);
  const content = strFromU8(unzipSync(new Uint8Array(await readFile(await file.path())))['content.xml']);
  await a.keyboard.press('Escape');
  check(/<office:annotation\b(?:(?!<\/office:annotation>)[\s\S])*Please @Ben check this/.test(content), 'the saved .odt has the comment as plain text');

  // Hostile names are text, cut and initialled sensibly.
  const names = {};
  const theirs = async () => {
    const l = await listed(a);
    return { name: l.others.find((o) => o.id === (l.others.find((p) => !['Ben', 'Dora', 'Rhea'].includes(p.name))?.id))?.name, circle: (await circles(a)).find((x) => !/Ben|Dora|Rhea|more/.test(x)) };
  };
  let was = await theirs();
  for (const [k, n] of Object.entries({ html: '<img src=x onerror="window.__pwned=1">', long: 'x'.repeat(500), blank: '     ', emoji: '🦊 Fox', rtl: 'علي حسن' })) {
    await mod(c, APP, (m, x) => m.renameCollab(x), n);
    await until(async () => { const x = await theirs(); return x.name !== was.name && x.circle !== was.circle; });
    names[k] = was = await theirs();
  }
  const pwned = await a.evaluate(() => !!window.__pwned || !!document.querySelector('.collab-people img, .ProseMirror-yjs-cursor img'));
  check(!pwned && names.html.name.startsWith('<img') && names.long.name.length === 40 && /^Guest \d{3}$/.test(names.blank.name)
    && /^writer:🦊:/.test(names.emoji.circle) && /^writer:عح:/.test(names.rtl.circle), `names with markup, 500 characters, only spaces, an emoji or Arabic stay text, cut and initialled (${JSON.stringify(names)})`);

  // Under a right-to-left interface the news sit at its start (right) corner, and Ben's caret
  // label at the start of a right-to-left line runs into the line, so the page edge cuts nothing.
  const I18N = '/src/lib/i18n/i18n.svelte.ts';
  await mod(a, I18N, (m) => m.setLocale('ar', false));
  await b.evaluate((q) => {
    const ed = document.querySelector(q).editor;
    ed.commands.focus(null, { scrollIntoView: false });
    ed.chain().setTextSelection(3).setTextDirection('rtl').setTextSelection(3).run();
  }, ED);
  const rtlNow = () => a.evaluate((q) => {
    const caret = document.querySelector(q), news = document.querySelector('.collab-news').getBoundingClientRect();
    const [bar, label] = [caret?.getBoundingClientRect(), caret?.firstElementChild?.getBoundingClientRect()];
    return { news: news.right > innerWidth / 2, label: !!label && !caret.hidden && label.right <= bar.right + 1 && label.left < bar.left };
  }, caretSel);
  await until(async () => { const x = await rtlNow(); return x.news && x.label; });
  const rtl = await rtlNow();
  check(rtl.news && rtl.label, `a right-to-left interface puts the news at its start corner, and a caret label runs into a right-to-left line (${JSON.stringify(rtl)})`);
  await b.evaluate((q) => document.querySelector(q).editor.commands.setTextDirection(null), ED);
  await mod(a, I18N, (m) => m.setLocale('en', false));

  // Ben leaves: following him ends.
  await a.click('.collab-people .person[aria-label^="Ben"]');
  await a.click('.collab-people [data-cmd="collabFollow"]');
  await b.context().close();
  await until(async () => await mod(a, PRES, (m) => m.following()) === null && await mod(e, PRES, (m) => m.following()) === null, 15_000);
  check(await mod(a, PRES, (m) => m.following()) === null && await mod(e, PRES, (m) => m.following()) === null, 'following ends when the one followed leaves');

  // Someone deletes the part another types in: the caret goes to where the part was, never into
  // another note, box or cell elsewhere. Of a text of its own the typing ends with a line.
  const P = (...content) => ({ type: 'paragraph', content: content.map((x) => (typeof x === 'string' ? { type: 'text', text: x } : x)) });
  const boxOf = (text) => ({ type: 'textBox', attrs: { width: 200, height: 80 }, content: [P(text)] });
  const rowOf = (...cells) => ({ type: 'tableRow', content: cells.map((x) => ({ type: 'tableCell', content: [P(x)] })) });
  const grid = { type: 'table', content: [rowOf('a1', 'b1'), rowOf('a2', 'MARK'), rowOf('a3', 'b3')] };
  const noted = (kind) => [...['One', 'Two', 'Three'].map((w, i) => P(w, { type: 'noteRef', attrs: { id: `n${i}`, kind } }, ' more')), P('Last'),
    { type: 'noteSection', content: ['first', 'MARK', 'third'].map((w, i) => ({ type: 'note', attrs: { id: `n${i}`, kind }, content: [{ type: 'text', text: w }] })) }];
  const item = (text) => ({ type: 'listItem', content: [P(text)] });
  const cut = (name) => (ed, name) => { let r; ed.state.doc.descendants((n, pos) => { if (n.type.name === name && n.textContent.includes('MARK')) r = [pos, pos + n.nodeSize]; }); ed.view.dispatch(ed.state.tr.delete(...r)); };
  const inside = (cmd) => (ed, cmd) => { ed.state.doc.descendants((n, pos) => { if (n.isText && n.text.includes('MARK')) ed.commands.setTextSelection(pos + 1); }); ed.commands[cmd](); };
  const dropNote = (ed) => ed.commands.deleteNote('n1');
  // Each: the document, what the other does, the block and offset the caret ends at, and
  // whether the typing goes on.
  const PARTS = {
    'a footnote': [noted('footnote'), dropNote, , 'Two more@3', false],
    'an endnote': [noted('endnote'), dropNote, , 'Two more@3', false],
    'the last block above the notes': [[P('One', { type: 'noteRef', attrs: { id: 'n0', kind: 'footnote' } }), P('MARK'), { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n0', kind: 'footnote' }, content: [{ type: 'text', text: 'first' }] }] }], cut(), 'paragraph', 'One@4', true],
    'a text box': [[P('One ', boxOf('first'), 'x'), P('Two ', boxOf('MARK'), 'more'), P('Three ', boxOf('third'))], cut(), 'textBox', 'Two more@4', false],
    'a row': [[P('Before'), grid, P('After')], inside(), 'deleteRow', 'b3@0', false],
    'a column': [[P('Before'), grid, P('After')], inside(), 'deleteColumn', 'a2@2', false],
    'a table before another': [[P('Before'), grid, { type: 'table', content: [rowOf('c', 'd')] }, P('After')], inside(), 'deleteTable', 'Before@6', false],
    'a list item': [[{ type: 'bulletList', content: [item('i1'), item('MARK'), item('i3')] }, P('After')], cut(), 'listItem', 'i3@0', true],
    'a paragraph': [[P('Alpha'), P('MARK'), P('Gamma')], cut(), 'paragraph', 'Gamma@0', true],
    'a footnote, back at once': [noted('footnote'), async (ed) => { ed.commands.deleteNote('n1'); await new Promise((r) => setTimeout(r, 200)); ed.commands.undo(); }, , 'MARKab@6', true],
  };
  const on = (page, fn, arg) => page.evaluate(([q, f, x]) => (0, eval)(f)(document.querySelector(q).editor, x), [ED, fn.toString(), arg]);
  const json = (page) => on(page, (ed) => JSON.stringify(ed.state.doc.toJSON()));
  const alike = () => until(async () => await json(a) === await json(c));
  const goneLine = () => c.locator('[data-news="gone"]').count();
  // The `focus` command waits for a frame, and the case before may have taken the keys from the text.
  const hasKeys = () => until(() => on(c, (ed) => ed.view.hasFocus()), 5000);
  const caretOf = () => on(c, (ed) => {
    const { $head } = ed.state.selection;
    let own = '';
    $head.parent.forEach((n) => { own += n.isText ? n.text : ''; });
    return `${own}@${$head.parentOffset}`;
  });
  for (const [what, [content, act, arg, want, goes]] of Object.entries(PARTS)) {
    await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, content);
    await alike();
    await until(async () => !(await goneLine()), 12_000);
    await c.bringToFront();
    await on(c, (ed) => { let at; ed.state.doc.descendants((n, pos) => { if (n.isText && n.text === 'MARK') at = pos + 4; }); ed.commands.focus(null, { scrollIntoView: false }); ed.commands.setTextSelection(at); });
    await hasKeys();
    await c.keyboard.type('ab');
    await alike();
    await a.waitForTimeout(700);
    await on(a, act, arg);
    await alike();
    await c.waitForTimeout(150);
    const at = await caretOf(), before = await json(c);
    await c.keyboard.type('XY');
    await c.waitForTimeout(700);
    const typed = await json(c) !== before, line = await goneLine();
    await c.keyboard.press('ArrowRight');
    const resumed = await on(c, (ed) => ed.view.hasFocus());
    await on(a, (ed) => { ed.commands.undo(); });
    await until(async () => (await json(c)).includes('MARKab'), 5000);
    await alike();
    const back = (await json(c)).includes('MARKab') && await json(a) === await json(c);
    check(at === want && typed === goes && line === (goes ? 0 : 1) && resumed && (back || /at once/.test(what)),
      `${what} deleted under the caret: it stands at ${at}, letters ${typed ? 'go in' : 'stop'}, ${line} line, an arrow goes on (${resumed}), an undo brings it back as typed (${back})`);
  }

  // An open header follows its variant to a page that shows it and goes on where it was only
  // emptied. With no page left it closes with a line, and the letters behind go nowhere.
  const SETUP = '/src/lib/components/pageSetupScope.svelte.ts';
  const pages = (page) => page.evaluate(() => [...document.querySelectorAll('.hf-zone.hf-header')].filter((z) => !z.closest('.hf-measure'))
    .sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top).map((z) => (z.querySelector('.tiptap') ?? z).textContent.trim() + (z.matches('.hf-active') ? '*' : '')).join());
  const openHead = async (page, n) => {
    await page.locator('.hf-zone.hf-header:not(.hf-measure-box)').nth(n).dispatchEvent('dblclick');
    await page.waitForSelector('.hf-active .tiptap', { timeout: 5000 });
  };
  const setUp = (page, patch) => mod(page, SETUP, (m, x) => m.pageSetup.apply(x), patch);
  const dropPart = (ed) => { const at = ed.state.doc.child(0).nodeSize + ed.state.doc.child(1).nodeSize; ed.view.dispatch(ed.state.tr.delete(at, ed.state.doc.content.size)); };
  // Each: the setup, the page Ben opens, what happens, the headers after his letters.
  const HEADS = {
    'its variant now on the next page': [{}, 0, () => setUp(a, { differentFirstPage: true }), 'F,H0abXY*,,H1', 0],
    'no page with its variant': [{ differentFirstPage: true }, 0, () => setUp(a, { differentFirstPage: false }), 'H0,H0,H1,H1', 1],
    'its section deleted': [{}, 2, () => on(a, dropPart), 'H0,H0', 1],
    'the header emptied by an undo': [{}, 0, () => on(a, (ed) => ed.commands.undo()), 'XY*,XY,H1,H1', 0],
    'its variant switched by Ben himself': [{ differentFirstPage: true }, 0, () => setUp(c, { differentFirstPage: false }), 'H0XY*,H0XY,H1,H1', 0],
  };
  for (const [what, [setup, n, act, want, line]] of Object.entries(HEADS)) {
    await a.bringToFront();
    await setUp(a, { differentFirstPage: false, differentOddEven: false });
    await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, [P('Zero'), { ...P('zero b'), attrs: { breakBefore: 'page' } },
      { ...P('One'), attrs: { sectionBreak: true, breakBefore: 'page' } }, { ...P('one b'), attrs: { breakBefore: 'page' } }]);
    await until(async () => (await pages(a)).split(',').length === 4);
    await a.waitForTimeout(700);
    // The first section's last: an undo empties it.
    for (const [page, text] of [[2, 'H1'], ...(/emptied/.test(what) ? [[0, '']] : []), [0, 'H0']]) {
      await openHead(a, page);
      const link = a.locator('.hf-bar [data-cmd="hfLinkPrevious"][aria-pressed="true"]');
      if (await link.count()) { await link.click(); await a.waitForTimeout(300); await a.waitForSelector('.hf-active .tiptap'); }
      await a.keyboard.press(`${MOD}+a`);
      await a.keyboard.press('Delete');
      if (text) await a.keyboard.type(text);
      await a.keyboard.press('Escape');
      await a.waitForTimeout(700);
    }
    if (!/emptied/.test(what)) {
      await setUp(a, { differentFirstPage: true });
      await a.waitForTimeout(300);
      await openHead(a, 0);
      await a.keyboard.press(`${MOD}+a`);
      await a.keyboard.type('F');
      await a.keyboard.press('Escape');
      await a.waitForTimeout(700);
      await setUp(a, { differentFirstPage: false, ...setup });
    }
    await a.waitForTimeout(700);
    await until(async () => await pages(a) === await pages(c));
    await until(async () => !(await goneLine()), 12_000);
    await c.bringToFront();
    await openHead(c, n);
    await c.keyboard.type('ab');
    await a.waitForTimeout(700);
    const text = await json(c);
    await act();
    await c.waitForTimeout(1500);
    const lines = await goneLine(), kept = await json(c);
    await c.keyboard.type('XY');
    await c.waitForTimeout(700);
    const heads = await pages(c), body = await json(c) === kept && (/deleted/.test(what) || kept === text);
    if (await c.locator('.hf-active').count()) await c.keyboard.press('Escape'); else await c.keyboard.press('ArrowRight');
    await c.waitForTimeout(100);
    const resumed = await on(c, (ed) => ed.view.hasFocus());
    check(heads === want && lines === line && body && resumed, `a header open, ${what}: ${heads}, ${lines} line, the text stays (${body}) and takes the keys again (${resumed})`);
  }
  await setUp(a, { differentFirstPage: false });

  // The same for a comment's box: it goes with the comment or its text, no letter reaches the
  // document, a line says so and an undo brings what was written back. It stays over an edit
  // beside its text, and over a resolve that hides handled comments.
  const boxText = () => c.evaluate(() => document.querySelector('.balloon textarea')?.value ?? null);
  const setHandled = (on) => mod(c, '/src/lib/storage/markup.svelte.ts', (m, x) => m.setShowResolved(x), on);
  const markAt = (ed) => { let at; ed.state.doc.descendants((n, pos) => { if (n.isText && n.text.includes('MARK')) at = pos + n.text.indexOf('MARK'); }); return at; };
  const select = (page) => on(page, `(ed) => { const at = (${markAt})(ed); ed.commands.focus(null, { scrollIntoView: false }); ed.commands.setTextSelection({ from: at, to: at + 4 }); }`);
  const doA = (body) => on(a, `(ed) => { const at = (${markAt})(ed); let id; ed.state.doc.descendants((n) => { id = n.marks.find((m) => m.type.name === 'comment')?.attrs.id ?? id; }); ${body} }`);
  const dropText = 'ed.commands.deleteRange({ from: at, to: at + 4 });';
  const BOXES = {
    'a reply, its comment removed': ['reply', 'ed.commands.removeComment(id);', false],
    'a reply, its text deleted': ['reply', dropText, false],
    'a reply, its comment resolved': ['reply', 'ed.commands.updateComment(id, { resolved: true });', true],
    'a new comment, its text deleted': ['new', dropText, false],
    'a new comment, its paragraph deleted': ['new', 'const $at = ed.state.doc.resolve(at); ed.commands.deleteRange({ from: $at.before(), to: $at.after() });', false],
    'a new comment, a letter put in before its text': ['new', "ed.commands.insertContentAt(at - 2, 'Q');", true],
  };
  await setHandled(false);
  for (const [what, [kind, act, stays]] of Object.entries(BOXES)) {
    await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, [P('Alpha'), P('Beta MARK two'), P('Gamma')]);
    await alike();
    // The new document may take the part of the case before: its line comes half a second on.
    await c.waitForTimeout(700);
    await until(async () => !(await goneLine()), 12_000);
    await c.bringToFront();
    if (kind === 'reply') {
      await select(a);
      await on(a, (ed) => { ed.commands.addComment({ author: 'Ann', text: 'hello' }); });
      await alike();
      await c.locator('.balloon button', { hasText: 'Reply' }).first().click();
    } else {
      await select(c);
      await hasKeys();
      await c.keyboard.press('Control+Alt+m');
    }
    await c.waitForSelector('.balloon textarea:focus', { timeout: 5000 });
    await c.keyboard.type('ab');
    await a.waitForTimeout(700);
    await doA(act);
    await alike();
    await c.waitForTimeout(150);
    const before = await json(c);
    await c.keyboard.type('XY');
    await c.waitForTimeout(700);
    const clean = await json(c) === before, line = await goneLine(), box = await boxText();
    await on(a, (ed) => { ed.commands.undo(); });
    await alike();
    await until(async () => await boxText() !== null, 3000);
    const back = await boxText();
    check(clean && line === (stays ? 0 : 1) && box === (stays ? 'abXY' : null) && back === (stays ? 'abXY' : 'ab'),
      `${what}: the box ${box === null ? 'goes' : `holds ${box}`}, the document stays (${clean}), ${line} line, after an undo the box holds ${back}`);
    await c.locator('.balloon textarea').first().press('Escape').catch(() => {});
  }
  await setHandled(true);

  // The person closes the field themselves while others type on: no line about a part gone.
  const typeOn = async (close) => {
    await a.bringToFront();
    const typing = on(a, async (ed) => { for (let i = 0; i < 30; i++) { ed.commands.insertContentAt(1, 'q'); await new Promise((r) => setTimeout(r, 50)); } });
    await a.waitForTimeout(300);
    await close();
    await typing;
    await c.waitForTimeout(300);
    return goneLine();
  };
  const CLOSED = {
    'a reply posted': async () => { await c.keyboard.type('ab'); await c.locator('.balloon button.primary').first().click(); },
    'a reply given up by Escape': () => c.keyboard.press('Escape'),
    'a reply cancelled': () => c.locator('.balloon button', { hasText: 'Cancel' }).first().click(),
    'the chat': async () => { await c.locator('.chat-pane textarea, .collab-chat textarea, textarea[placeholder^="Message"]').first().focus({ timeout: 3000 }); await c.keyboard.press('Escape'); },
  };
  for (const [what, close] of Object.entries(CLOSED)) {
    await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, [P('Alpha'), P('Beta MARK two')]);
    await alike();
    await c.waitForTimeout(700);
    await until(async () => !(await goneLine()), 12_000);
    if (/reply/.test(what)) {
      await select(a);
      await on(a, (ed) => { ed.commands.addComment({ author: 'Ann', text: 'hello' }); });
      await alike();
      await c.locator('.balloon button', { hasText: 'Reply' }).first().click();
      await c.waitForSelector('.balloon textarea:focus', { timeout: 5000 });
    } else if (!await c.locator('textarea[placeholder^="Message"]').count()) await c.click('[data-cmd="collabChat"]');
    const line = await typeOn(close);
    check(line === 0, `${what} while another types: ${line} line`);
  }

  // A dialog writes into the object it was opened on, whatever others do meanwhile: its place
  // moves with a paragraph gone before it, a letter in its own and an undo of its deletion.
  // Deleted, OK writes nothing, the dialog stays with what was typed and a line says so.
  const EDITS = {
    before: (ed) => ed.commands.deleteRange({ from: 0, to: ed.state.doc.child(0).nodeSize }),
    beside: (ed) => ed.commands.insertContentAt(ed.state.doc.child(0).nodeSize + 1, 'Q'),
    gone: (ed) => { const at = ed.state.doc.child(0).nodeSize; ed.commands.deleteRange({ from: at, to: at + ed.state.doc.child(1).nodeSize }); },
  };
  const series = [{ name: 's', color: '#ff0000', values: [1] }];
  const field = (type) => ['odf-edit-field', { type }];
  // The node and its attributes by number, the event that opens it, its field and the value;
  // a text node: the dialog acts on the selection in it.
  const FIELDS = {
    formula: [(n) => ({ latex: `x${n}` }), ['odf-edit-formula', { latex: 'x1', display: false }], 'textarea', 'NEW'],
    contentControl: [(n) => ({ alias: `c${n}` }), ['odf-form-control-dialog'], 'input', 'NEW'],
    dateTimeField: [(n) => ({ value: `200${n}-01-01T00:00:00.000Z`, fixed: true }), field('dateTimeField'), 'input[type=checkbox]', true],
    tableOfContents: [(n) => ({ title: `T${n}` }), field('tableOfContents'), 'input', 'NEW'],
    indexEntry: [(n) => ({ term: `t${n}` }), field('indexEntry'), '[data-field=term]', 'NEW'],
    image: [(n) => ({ src: 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=', width: 90, height: 60, chart: { kind: 'bar', title: `c${n}`, categories: ['x'], series } }), ['edentext-open-chart-dialog'], '[data-chart-title]', 'NEW'],
    conditionalText: [(n) => ({ condition: `a == ${n}`, then: 'y', else: 'n' }), field('conditionalText'), 'input', 'NEW == 1'],
    text: [, ['odf-open-paragraph-dialog'], 'select', 'center'],
  };
  // The line stands in the open dialog's layer, in view and over whatever is there.
  const seenLine = () => c.evaluate(() => {
    const line = document.querySelector('dialog:modal [data-news="gone"]'), r = line?.getBoundingClientRect();
    if (!r || r.width < 50 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) return false;
    line.style.pointerEvents = 'auto';
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    line.style.pointerEvents = '';
    return top === line;
  });
  const objects = (type) => on(c, (ed, type) => { const o = []; ed.state.doc.forEach((block, at) => {
    if (type === 'text') o.push([at + 1, JSON.stringify([block.attrs.textAlign, block.textContent.slice(-1)])]);
    else if (block.type.name === type) o.push([at, JSON.stringify(block.attrs)]);
    else block.forEach((n, off) => { if (n.type.name === type) o.push([at + 1 + off, JSON.stringify(n.attrs)]); });
  }); return o; }, type);
  for (const [type, [attrs, [event, detail], sel, value]] of Object.entries(FIELDS)) {
    const got = [];
    for (const [act, fn] of Object.entries(EDITS)) {
      const one = (n) => (type === 'text' ? P(`word${n}`) : type === 'tableOfContents' ? { type, attrs: attrs(n) } : P('p', { type, attrs: attrs(n) }, 'z'));
      await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, [0, 1, 2].map(one));
      await alike();
      await c.waitForTimeout(700);
      await until(async () => !(await goneLine()), 12_000);
      const was = await objects(type);
      if (type === 'text') await on(c, (ed, at) => { ed.commands.focus(null, { scrollIntoView: false }); ed.commands.setTextSelection(at + 2); }, was[1][0]);
      await c.evaluate(([e, d]) => window.dispatchEvent(new CustomEvent(e, { detail: d })), [event, type === 'text' ? null : { ...detail, pos: was[1][0] }]);
      const input = c.locator(`dialog[open] ${sel}`).first();
      await input.waitFor({ timeout: 5000 });
      if (value === true) await input.check(); else if (sel === 'select') await input.selectOption(value); else await input.fill(value);
      await on(a, fn);
      await alike();
      await c.locator('dialog[open] .primary').click();
      await c.waitForTimeout(150);
      const now = (await objects(type)).map(([, x]) => { const i = was.findIndex(([, w]) => w === x); return i < 0 ? 'NEW' : i; });
      const open = await c.locator('dialog[open]').count(), kept = !open || value === true || await input.inputValue() === value;
      got.push(`${now}${open ? ` open${kept ? '' : ' emptied'}` : ''}${await goneLine() ? ' line' : ''}${await seenLine() ? ' in the dialog' : ''}`);
      await c.evaluate(() => document.querySelectorAll('dialog[open]').forEach((x) => x.close()));
    }
    check(got.join('; ') === 'NEW,2; 0,NEW,2; 0,2 open line in the dialog', `the ${type} dialog writes into its own object: ${got.join('; ')}`);
  }

  // A chapter's menu and its drag in the navigator act on that chapter, whichever of the same
  // title others add before it, and on none once they deleted it.
  await mod(c, '/src/lib/storage/navigator.svelte.ts', (m) => m.setNavigator({ open: true, tab: 'headings' }));
  const H = (text) => ({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] });
  const OTHERS = {
    above: (ed) => ed.commands.insertContentAt(0, [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Same' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'new' }] }]),
    gone: (ed) => { const { doc } = ed.state; ed.commands.deleteRange({ from: doc.child(0).nodeSize + doc.child(1).nodeSize, to: doc.content.size - doc.child(5).nodeSize - doc.child(4).nodeSize }); },
  };
  const row = (n) => c.locator('.navigator-pane [role="treeitem"]').nth(n);
  const drag = (n, types, half = 0) => row(n).evaluate((el, [types, half]) => {
    const { left, top, height } = el.getBoundingClientRect();
    for (const type of types) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: left + 5, clientY: top + 2 + half * height, dataTransfer: new DataTransfer() }));
  }, [types, half]);
  // Each chapter by its level and its text, the caret's selection for the one that selects.
  const outline = () => on(c, (ed) => { let o = ''; ed.state.doc.forEach((n) => { o += n.type.name === 'heading' ? `${o ? ' ' : ''}${n.attrs.level}` : n.textContent; }); return o; });
  const pick = (label) => async () => { await c.locator('.navigator-pane .cm-menu button', { hasText: label }).click(); };
  const menuOf = () => row(1).click({ button: 'right' });
  const NAV = {
    'Delete chapter': [menuOf, pick('Delete chapter'), '1new 1one 1three'],
    'Move chapter up': [menuOf, pick('Move chapter up'), '1new 1two 1one 1three'],
    'Demote': [menuOf, pick('Demote'), '1new 1one 2two 1three'],
    'Select chapter': [menuOf, async () => { await pick('Select chapter')(); await on(c, (ed) => ed.commands.deleteSelection()); }, '1new 1one 1 1three'],
    'a drag to the end': [() => drag(1, ['dragstart']), async (n) => { await drag(n - 1, ['dragover', 'drop'], 0.8); }, '1new 1one 1three 1two'],
  };
  for (const [what, [open, act, want]] of Object.entries(NAV)) {
    const got = [];
    for (const [who, fn] of Object.entries(OTHERS)) {
      await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, ['one', 'two', 'three'].flatMap((x) => [H('Same'), P(x)]));
      await alike();
      await until(async () => !(await goneLine()), 12_000);
      await until(async () => await c.locator('.navigator-pane [role="treeitem"]').count() === 3);
      await on(c, (ed) => ed.commands.setTextSelection(1));
      await open();
      await on(a, fn);
      await alike();
      const n = who === 'above' ? 4 : 2;
      await until(async () => await c.locator('.navigator-pane [role="treeitem"]').count() === n);
      await act(n);
      await c.waitForTimeout(150);
      got.push(`${await outline()}${await goneLine() ? ' line' : ''}`);
    }
    check(got.join('; ') === `${want}; 1one 1three line`, `${what} in the navigator keeps to its chapter: ${got.join('; ')}`);
  }
  await mod(c, '/src/lib/storage/navigator.svelte.ts', (m) => m.setNavigator({ open: false }));

  // The open context menu keeps to the object it was opened on, and to the row the caret was in.
  const rows = [{ type: 'table', content: [0, 1, 2].map((n) => rowOf(`r${n}`)) }];
  const texts = () => on(c, (ed) => { const o = []; ed.state.doc.descendants((n) => { if (n.isText) o.push(n.text); }); return o; });
  const rowAt = (ed, n) => { let at = 1; for (let i = 0; i < n; i++) at += ed.state.doc.child(0).child(i).nodeSize; return [at, at + ed.state.doc.child(0).child(n).nodeSize]; };
  const ROW_EDITS = {
    before: `(ed) => { const [from, to] = (${rowAt})(ed, 0); ed.commands.deleteRange({ from, to }); }`,
    beside: `(ed) => { ed.commands.insertContentAt((${rowAt})(ed, 1)[0] + 3, 'Q'); }`,
    gone: `(ed) => { const [from, to] = (${rowAt})(ed, 1); ed.commands.deleteRange({ from, to }); }`,
  };
  const MENUS = [
    ['indexEntry', FIELDS.indexEntry[0], ['Delete Entry'], '2; 0,2; 0,2 line'],
    ['dateTimeField', FIELDS.dateTimeField[0], ['Lock Field'], 'NEW,2; 0,NEW,2; 0,2 line'],
    ['dateTimeField', FIELDS.dateTimeField[0], ['Update Field'], 'NEW,2; 0,NEW,2; 0,2 line'],
    ['image', FIELDS.image[0], ['Delete'], '2; 0,2; 0,2 line'],
    ['image', FIELDS.image[0], ['Rotate', 'Rotate right 90°'], 'NEW,2; 0,NEW,2; 0,2 line'],
    ['row', null, ['Delete', 'Delete row'], 'r2; r0,r2; r0,r2 line'],
  ];
  for (const [type, attrs, labels, want] of MENUS) {
    const got = [];
    for (const fn of Object.values(type === 'row' ? ROW_EDITS : EDITS)) {
      await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, type === 'row' ? rows : [0, 1, 2].map((n) => P('p', { type, attrs: attrs(n) }, 'z')));
      await alike();
      await c.waitForTimeout(700);
      await until(async () => !(await goneLine()), 12_000);
      const was = type === 'row' ? null : await objects(type);
      const at = await on(c, (ed, [pos, row]) => {
        const el = row ? ed.view.dom.querySelectorAll('td')[1].querySelector('p') : ed.view.nodeDOM(pos), r = el.getBoundingClientRect();
        return [r.left + Math.min(r.width / 2, 8), r.top + r.height / 2];
      }, [was?.[1][0], !was]);
      await c.mouse.click(...at, { button: 'right' });
      const entry = (label) => c.locator('.cm-menu').getByText(label, { exact: true }).last();
      for (const label of labels.slice(0, -1)) await entry(label).click();
      await entry(labels.at(-1)).waitFor({ timeout: 5000 });
      await on(a, fn);
      await alike();
      await entry(labels.at(-1)).click();
      await c.waitForTimeout(150);
      const now = was ? (await objects(type)).map(([, x]) => { const i = was.findIndex(([, w]) => w === x); return i < 0 ? 'NEW' : i; }) : await texts();
      got.push(`${now}${await goneLine() ? ' line' : ''}`);
    }
    check(got.join('; ') === want, `the menu's ${labels.at(-1)} (${type}) acts on what it was opened on: ${got.join('; ')}`);
  }

  // A drag goes on while others edit and changes what it began on; that deleted, it ends with a line.
  const tableOf = (n) => ({ type: 'table', content: ['a', 'b', 'c'].map((r) => ({ ...rowOf(`${r}1`, `${r}2`), attrs: { rowHeight: 40 + n } })) });
  const wrapped = (n, wrap = 'left') => P('p', { type: 'image', attrs: { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=', width: 60 + n, height: 40, wrap } }, ' text beside it');
  const tabbed = (n) => ({ ...P(`tab${n}`), attrs: { tabStops: `${3 + n}l` } });
  const edge = (dx, dy) => async () => (await c.evaluate(([q, dx, dy]) => {
    const r = document.querySelector(q).querySelectorAll('table')[1].querySelectorAll('tr')[1].querySelector('td').getBoundingClientRect();
    return [dx ? r.right : r.left + r.width / 2, dy ? r.bottom : r.top + r.height / 2];
  }, [ED, dx, dy]));
  const mid = async (el) => { await el.waitFor({ timeout: 5000 }); const r = await el.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const firstRow = (ed) => { const at = ed.state.doc.child(0).nodeSize + 1; ed.commands.deleteRange({ from: at, to: at + ed.state.doc.child(1).child(0).nodeSize }); };
  const DRAGS = {
    'a column border': [tableOf, edge(1, 0), 'NEW,2; 0,NEW,2; 0,2 line; 0,NEW,2'],
    'a row border': [tableOf, edge(0, 1), 'NEW,2; 0,NEW,2; 0,2 line; 0,NEW,2'],
    "a table's corner": [tableOf, async () => { await c.mouse.move(...await edge(0, 0)()); return mid(c.locator('.table-scale-handle')); }, 'NEW,2; 0,NEW,2; 0,2 line; 0,NEW,2'],
    'a wrapped picture': [wrapped, () => mid(c.locator(`${ED} .image-node`).nth(1)), 'NEW,2; 0,NEW,2; 0,2 line'],
    'a tab stop': [tabbed, () => mid(c.locator('.ruler .stop').first()), 'NEW,2; 0,NEW,2; 0,2 line'],
  };
  // What a drag sets: a table's margins, widths and heights, a picture's place, the tab stops.
  const shapes = () => on(c, (ed) => { const o = []; ed.state.doc.forEach((block) => {
    if (!block.textContent) return;
    // A picture may land in another paragraph under the pointer: it counts alone.
    const pictures = [];
    block.descendants((n) => { if (n.type.name === 'image') pictures.push([JSON.stringify(n.attrs)]); });
    if (pictures.length || /text beside/.test(block.textContent)) { o.push(...pictures); return; }
    const of = [JSON.stringify(block.attrs)];
    block.descendants((n) => { if (['tableRow', 'tableCell'].includes(n.type.name)) of.push(JSON.stringify(n.attrs)); });
    o.push(of);
  }); return o; });
  for (const [what, [make, grip, want]] of Object.entries(DRAGS)) {
    const got = [];
    for (const fn of [...Object.values(EDITS), ...(make === tableOf ? [firstRow] : [])]) {
      await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, [0, 1, 2].map((n) => make(n)));
      await alike();
      await c.waitForTimeout(700);
      await until(async () => !(await goneLine()), 12_000);
      await on(c, (ed) => { ed.commands.focus(null, { scrollIntoView: false }); ed.commands.setTextSelection(ed.state.doc.child(1).type.name === 'table' ? ed.state.doc.content.size - 1 : ed.state.doc.child(0).nodeSize + 2); });
      await c.waitForTimeout(100);
      const was = (await shapes()).map((x) => new Set(x));
      const [x, y] = await grip(), down = make === wrapped ? 0 : 15;
      await c.mouse.move(x - 1, y - 1);
      await c.mouse.move(x, y);
      await c.mouse.down();
      await c.mouse.move(x + 20, y + down, { steps: 3 });
      await on(a, fn);
      await alike();
      await c.waitForTimeout(150);
      await c.mouse.move(x + 50, y + 2 * down, { steps: 3 });
      await c.mouse.up();
      await c.waitForTimeout(300);
      const now = (await shapes()).map((x) => { const i = was.findIndex((w) => x.every((y) => w.has(y))); return i < 0 ? 'NEW' : i; });
      got.push(`${now}${await goneLine() ? ' line' : ''}`);
    }
    check(got.join('; ') === want, `a drag of ${what} goes on where it began: ${got.join('; ')}`);
  }

  // A frame's handles and a freely placed one keep to the frame they were pressed on: what is
  // written follows the pointer's travel in the window alone, wherever others move the frame.
  const GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';
  const framed = (type, attrs, ...content) => (n) => P('y', { type, attrs: { width: 160 + n, height: 80, ...attrs }, ...(content.length ? { content } : {}) }, 'z');
  const picture = (attrs) => framed('image', { src: GIF, ...attrs }), box = (attrs) => framed('textBox', attrs, P('in'));
  const chart = { chart: { kind: 'bar', title: 'c', categories: ['x'], series } }, loose = { wrap: 'through', wrapOffset: 5, wrapOffsetY: 1 };
  const E = '.image-resize-e', TURN = '.image-rotate-handle';
  // Each: the frame, the handle (none: the frame itself), what the travel of 40, 24 px writes.
  const wider = 'width 40', moved = 'wrapOffset 1.06, wrapOffsetY 0.64';
  const GRIPS = {
    "a picture's width": [picture(), E, wider],
    "a chart's width": [picture(chart), E, wider],
    "a text box's width": [box(), E, wider],
    "a shape's width": [box({ shapeKind: 'ellipse' }), E, wider],
    "a line's end": [box({ shapeKind: 'line' }), '.textbox-line-end >> nth=1', 'width 40, height 24'],
    "a picture's crop": [picture(), E, 'width -40, crop', true],
    "a picture's turn": [picture(), TURN, 'rotation'],
    "a text box's turn": [box(), TURN, 'rotation'],
    'a free picture': [picture(loose), '', moved],
    'a free text box': [box(loose), '', moved],
    "a free picture's corner": [picture(loose), '.image-resize-nw', 'width -40, height -20, wrapOffset 1.06, wrapOffsetY 0.5'],
    "a free text box's corner": [box(loose), '.image-resize-nw', 'width -40, height -20, wrapOffset 1.06, wrapOffsetY 0.5'],
    'a picture in the line': [picture(), '', 'behind -1'],
  };
  const frames = () => on(c, (ed) => { const o = []; ed.state.doc.descendants((n, pos) => { if (['image', 'textBox'].includes(n.type.name)) o.push([pos, { ...n.attrs, behind: ed.state.doc.resolve(pos).parent.textBetween(ed.state.doc.resolve(pos).parentOffset + n.nodeSize, ed.state.doc.resolve(pos).parent.content.size).length }]); }); return o; });
  const FRAME_EDITS = [...Object.values(EDITS), (ed) => { ed.view.dispatch(ed.state.tr.split(ed.state.doc.child(0).nodeSize + 2)); }];
  for (const [what, [make, grip, wrote, crop]] of Object.entries(GRIPS)) {
    const got = [], values = new Set(), inLine = wrote === 'behind -1';
    for (const fn of FRAME_EDITS) {
      await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, [0, 1, 2].map(make));
      await alike();
      await c.waitForTimeout(700);
      await until(async () => !(await goneLine()), 12_000);
      const was = await frames();
      await on(c, (ed, [pos, crop]) => { ed.commands.focus(null, { scrollIntoView: false }); ed.commands.setNodeSelection(pos); if (crop) ed.commands.toggleCropMode(); }, [was[1][0], crop]);
      await c.waitForTimeout(100);
      const frame = c.locator(`${ED} :is(.image-node, .textbox-node)`).nth(1);
      const [cx, y] = await mid(grip ? frame.locator(grip) : frame), down = crop || inLine || /width/.test(what) ? 0 : 1, dx = crop ? -1 : inLine ? 4 : 1;
      // A box is dragged by its edge, clear of the handles in its middle and corners.
      const x = grip ? cx : cx - 40, top = grip ? y : y - 38;
      await c.mouse.move(x, top);
      await c.mouse.down();
      await c.mouse.move(x + 20 * dx, top + 12 * down, { steps: 3 });
      await on(a, fn);
      await alike();
      await c.waitForTimeout(150);
      // In one step: a picture in the line lands wherever the pointer stops.
      await c.mouse.move(x + 40 * dx, top + 24 * down);
      await c.mouse.up();
      await c.waitForTimeout(150);
      const same = (p, q) => JSON.stringify(p) === JSON.stringify(q), now = await frames();
      got.push(`${now.map(([, x]) => { const i = was.findIndex(([, w]) => same(w, x)); return i < 0 ? 'NEW' : i; })}${await goneLine() ? ' line' : ''}`);
      for (const [, x] of now) if (!was.some(([, w]) => same(w, x))) {
        const w = was[1][1], keys = Object.keys(x).filter((k) => !same(x[k], w[k]));
        values.add(keys.map((k) => (typeof x[k] === 'number' ? `${k} ${+(x[k] - (w[k] ?? 0)).toFixed(2)}` : k)).join(', '));
      }
    }
    check(got.join('; ') === `${inLine ? '2,NEW' : 'NEW,2'}; 0,NEW,2; 0,2 line; 0,NEW,2` && values.size === 1 && [...values][0].startsWith(wrote), `${what} is dragged on the frame it began on: ${got.join('; ')} (${[...values].join(' | ')})`);
  }

  // So do the dialogs on the paragraph, the letters or the table row at the selection.
  const word = (n) => P(`word${n}`), own = 'NEW,2; 0,NEW,2; 0,2 open line';
  const PLACES = {
    'tab stops': [word, 'odf-open-tabs-dialog', null, 'input', '3', own],
    character: [word, 'odf-open-character-dialog', null, 'input[type=checkbox]', true, own],
    caption: [word, 'odf-open-caption-dialog', null, 'input', 'NEW', '1,NEW,2; 0,1,NEW,2; 0,2 open line'],
    'table properties': [tableOf, 'odf-open-table-properties', 'Row', 'input[inputmode=decimal]:visible', '3', own.replace(' open', '')],
  };
  const blocks = () => on(c, (ed) => { const o = []; ed.state.doc.forEach((n) => { if (n.textContent && n.type.name !== 'noteSection') o.push(JSON.stringify(n.toJSON()).replace('Q', '')); }); return o; });
  for (const [what, [make, event, tab, sel, value, want]] of Object.entries(PLACES)) {
    const got = [];
    for (const fn of Object.values(EDITS)) {
      // Into a table's cell, not between its rows.
      const act = make === tableOf && fn === EDITS.beside ? (ed) => { ed.commands.insertContentAt(ed.state.doc.child(0).nodeSize + 4, 'Q'); } : fn;
      await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, [0, 1, 2].map(make));
      await alike();
      await c.waitForTimeout(700);
      await until(async () => !(await goneLine()), 12_000);
      const was = await blocks();
      await on(c, (ed) => {
        const at = ed.state.doc.child(0).nodeSize, table = ed.state.doc.child(1).type.name === 'table';
        ed.commands.focus(null, { scrollIntoView: false });
        ed.commands.setTextSelection(table ? at + 5 : { from: at + 1, to: at + 6 });
      });
      await c.evaluate((e) => window.dispatchEvent(new CustomEvent(e)), event);
      if (tab) await c.locator('dialog[open]').getByRole('tab', { name: tab, exact: true }).click();
      const input = c.locator(`dialog[open] ${sel}`).first();
      await input.waitFor({ timeout: 5000 });
      if (value === true) await input.check(); else await input.fill(value);
      await on(a, act);
      await alike();
      await c.locator('dialog[open] .primary').click();
      await c.waitForTimeout(150);
      const now = (await blocks()).map((x) => { const i = was.indexOf(x); return i < 0 ? 'NEW' : i; });
      got.push(`${now}${await c.locator('dialog[open]').count() ? ' open' : ''}${await goneLine() ? ' line' : ''}`);
      await c.evaluate(() => document.querySelectorAll('dialog[open]').forEach((x) => x.close()));
    }
    check(got.join('; ') === want, `the ${what} dialog writes where it was opened: ${got.join('; ')}`);
  }

  // So do the prompts for one value and the fields of the ribbon, whose answer comes later.
  const numbered = (n) => ({ type: 'orderedList', content: [{ type: 'listItem', content: [P(`item${n}`)] }] });
  const said = (n) => P({ type: 'text', text: `word${n}`, marks: [{ type: 'comment', attrs: { id: `c${n}` } }] });
  const withNote = (n) => P(`word${n}`, { type: 'noteRef', attrs: { id: `n${n}`, kind: 'footnote' } });
  const notes = { type: 'noteSection', content: [0, 1, 2].map((n) => ({ type: 'note', attrs: { id: `n${n}`, kind: 'footnote' }, content: [{ type: 'text', text: `note${n}` }] })) };
  const PICTURES = '/src/lib/components/pictureFile.ts', NUMBERS = '/src/lib/editor/numberingValue.ts';
  const MERGE = '/src/lib/components/mailMerge.ts', INFO = '/src/lib/components/toolbar/docInfoLabel.ts';
  const prompt = (url, name) => () => on(c, async (ed, [url, name]) => { void (await import(url))[name](ed); }, [url, name]);
  const inRibbon = (cmd) => async () => { await c.click('.ribbon-tab:has-text("Layout")'); return `.ribbon [data-cmd="${cmd}"] input`; };
  // The boxes and lists on the selected word: `opener` opens the list, `sel` is what takes the answer.
  const atHome = (sel, opener, tab = 'Home') => async () => {
    await c.locator(`.ribbon-tab:has-text("${tab}")`).first().click();
    await on(c, (ed) => { const at = ed.state.doc.child(0).nodeSize; ed.commands.setTextSelection({ from: at + 1, to: at + 6 }); });
    if (opener) await c.click(opener);
    return sel;
  };
  const entry = (label) => async () => {
    const at = await on(c, (ed) => { const r = ed.view.coordsAtPos(ed.state.selection.from); return [r.left, (r.top + r.bottom) / 2]; });
    await c.mouse.click(...at, { button: 'right' });
    await c.locator('.cm-menu').getByText(label).first().click();
  };
  const open = 'NEW,2; 0,NEW,2; 0,2 open line', done = 'NEW,2; 0,NEW,2; 0,2 line';
  // Each: the block, what asks, the answer, what is written; a note's own mark renumbers the next.
  const ANSWERS = {
    'the numbering value': [numbered, prompt(NUMBERS, 'askNumberingValue'), '7', open],
    'the number format': [numbered, prompt(NUMBERS, 'askNumberFormat'), '(#)', open],
    'a comment reply': [said, entry(/^Reply/), 'NEW', open],
    'a note mark': [withNote, entry(/^Custom/), 'NEW', 'NEW,NEW; 0,NEW,NEW; 0,NEW open line'],
    'a picture by its address': [word, prompt(PICTURES, 'insertPictureFromUrl'), `${URL0}hs.png`, open],
    'a picture in place of one': [picture(), prompt(PICTURES, 'insertPictureFromUrl'), `${URL0}hs.png`, open],
    'a merge field': [word, prompt(MERGE, 'askMergeField'), 'City', open],
    'a placeholder': [word, prompt(INFO, 'insertPlaceholder'), 'City', open],
    'the indent field': [word, inRibbon('indentLeft'), '1', done],
    'the spacing field': [word, inRibbon('spaceBefore'), '9', done],
    'the font size': [word, atHome('.ribbon .rb-combo-input >> nth=1'), '30', done],
    'the font name': [word, atHome('.ribbon .rb-combo-input >> nth=0'), 'Arial', done],
    'the font colour': [word, atHome('.color-cell >> nth=5', '.ribbon [data-cmd="fontColor"] .color-chevron'), null, done],
    // The date takes the whole word's place, so its paragraph has no text left to list.
    'a date from the list': [word, atHome('.dt-cell', '.ribbon .dt-trigger', 'Insert'), null, '2; 0,2; 0,2 line'],
  };
  const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await c.route('**/hs.png', (r) => r.fulfill({ contentType: 'image/png', body: PIXEL }));
  // Pictures in the text, and what `NEW` reached.
  const reached = () => on(c, (ed) => { let n = 0; ed.state.doc.descendants((x) => { n += +(x.type.name === 'image'); }); return [n, JSON.stringify(ed.getJSON()).split('"NEW"').length - 1]; });
  for (const [what, [make, ask, value, want]] of Object.entries(ANSWERS)) {
    const got = [], hits = [], into = make === numbered ? 3 : 1, over = /in place/.test(what);
    for (const fn of Object.values(EDITS)) {
      const content = [0, 1, 2].map(make), act = fn === EDITS.beside && into === 3 ? (ed) => { ed.commands.insertContentAt(ed.state.doc.child(0).nodeSize + 3, 'Q'); } : fn;
      await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, make === withNote ? [...content, notes] : content);
      await alike();
      await c.waitForTimeout(700);
      await until(async () => !(await goneLine()), 12_000);
      await on(c, (ed, [into, over, note]) => {
        const at = ed.state.doc.child(0).nodeSize + into;
        ed.commands.focus(null, { scrollIntoView: false });
        if (over) ed.commands.setNodeSelection(at + 1); else ed.commands.setTextSelection(at + (note ? 5 : 2));
      }, [into, over, make === withNote]);
      const was = await blocks(), field = c.locator(await ask() ?? 'dialog[open] input').first();
      if (value !== null) await field.fill(value);
      await on(a, act);
      await alike();
      if (value !== null) await field.press('Enter'); else await field.click();
      await c.waitForTimeout(400);
      const now = (await blocks()).map((x) => { const i = was.indexOf(x); return i < 0 ? 'NEW' : i; });
      got.push(`${now}${await c.locator('dialog[open]').count() ? ' open' : ''}${await goneLine() ? ' line' : ''}`);
      hits.push((await reached()).join('/'));
      await c.evaluate(() => document.querySelectorAll('dialog[open]').forEach((x) => x.close()));
    }
    check(got.join('; ') === want && (!over || hits.join() === '2/0,3/0,2/0') && (make !== withNote || /^0.[1-9],0.[1-9],0.0$/.test(hits.join())), `${what} goes where it was asked for: ${got.join('; ')} (${hits})`);
  }

  // A row's height typed while someone deletes that row goes into no other row.
  await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, [tableOf(0)]);
  await alike();
  await c.waitForTimeout(700);
  await until(async () => !(await goneLine()), 12_000);
  const rowsNow = () => on(c, (ed) => ed.state.doc.child(0).content.toJSON().map((r) => JSON.stringify(r)));
  const wasRows = await rowsNow();
  await on(c, (ed) => { ed.commands.focus(null, { scrollIntoView: false }); ed.commands.setTextSelection(ed.state.doc.child(0).child(0).nodeSize + 4); });
  await c.locator('.ribbon-tab:has-text("Layout")').last().click();
  await c.fill('.ribbon [data-cmd="rowHeight"] input', '3');
  await on(a, (ed) => { const t = ed.state.doc.child(0), at = 1 + t.child(0).nodeSize; ed.commands.deleteRange({ from: at, to: at + t.child(1).nodeSize }); });
  await alike();
  await c.keyboard.press('Enter');
  await c.waitForTimeout(300);
  const leftRows = (await rowsNow()).map((r) => wasRows.indexOf(r)), rowLine = await goneLine();
  check(leftRows.join() === '0,2' && rowLine === 1, `a row height goes into no other row once its own is deleted: ${leftRows} (${rowLine} line)`);

  // A margin drag on either ruler and the page setup menu stay with the section they began in;
  // that deleted, they change nothing. The columns menu holds the caret's own paragraph.
  const SCOPE = '/src/lib/components/pageSetupScope.svelte.ts';
  const opening = (text) => ({ ...P(text), attrs: { sectionBreak: true, breakBefore: 'page' } });
  const sectioned = [P('zero'), P('zero b'), opening('one'), P('one b'), opening('two'), P('two b'), opening('three'), P('three b')];
  const cutOut = (from, to) => () => on(a, (ed, [from, to]) => { const at = []; ed.state.doc.forEach((n, o) => { if (n.textContent === from) at[0] = o; if (n.textContent === to) at[1] = o + n.nodeSize; }); ed.commands.deleteRange({ from: at[0], to: at[1] }); }, [from, to]);
  const caretTo = (page, text) => on(page, (ed, text) => { let at = 0; ed.state.doc.forEach((n, o) => { if (n.textContent === text) at = o + 2; }); ed.chain().focus(null, { scrollIntoView: false }).setTextSelection(at).scrollIntoView().run(); }, text);
  const breakIn = async () => {
    await caretTo(a, 'zero b');
    await a.click('.ribbon-tab:has-text("Layout")');
    await a.click('.ribbon [data-cmd="breaks"]');
    await a.locator('.ribbon [data-cmd^="sectionBreak-"]').first().click();
  };
  const SECTION_EDITS = [breakIn, cutOut('one', 'one b'), cutOut('two b', 'two b'), cutOut('two', 'two b')];
  // Each block's left and top margin and its columns.
  const setups = () => on(c, async (ed, url) => {
    const { pageSetup } = await import(url), o = {}, at = [];
    ed.state.doc.descendants((n, pos, parent) => { if (n.isTextblock && n.textContent) at.push([n.textContent, pos + 1, parent.type.name === 'columns']); });
    for (const [text, pos, columns] of at) {
      ed.commands.setTextSelection(pos);
      await new Promise((r) => setTimeout(r, 30));
      o[text] = `${pageSetup.shown.margins.left.toFixed(1)}/${pageSetup.shown.margins.top.toFixed(1)}${columns ? ' columns' : ''}`;
    }
    return o;
  }, SCOPE);
  const marginDrag = (sel, dx, dy) => async (act, i) => {
    // The top handle clear of the horizontal ruler.
    if (dy) await c.evaluate(() => { document.querySelector('.editor').scrollTop -= 200; });
    await c.waitForTimeout(200);
    const [x, y] = await mid(c.locator(sel).first());
    await c.mouse.move(x, y);
    await c.mouse.down();
    await c.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 });
    await act();
    // The page scrolled under the pointer meanwhile: the margin goes on with both.
    const by = dy && i === 1 ? 60 : 0;
    if (by) { await c.mouse.wheel(0, by); await c.waitForTimeout(300); }
    await c.mouse.move(x + dx, y + dy - by, { steps: 3 });
    await c.mouse.up();
  };
  const setupMenu = (menu, entry) => async (act) => {
    await c.click('.ribbon-tab:has-text("Layout")');
    await c.click(`.ribbon [data-cmd="${menu}"]`);
    if (menu === 'margins') await c.locator('.ribbon [data-cmd="setupScope"]').first().selectOption('section');
    await act();
    await c.click(`.ribbon [data-cmd="${entry}"]`);
  };
  const HELD = 'two,two b; two,two b; two; line';
  for (const [what, way, want] of [
    ['a side margin on the ruler', marginDrag('.ruler .page-margin', 40, 0), HELD],
    ['a top margin on the ruler', marginDrag('.vruler-rail .handle', 0, 40), HELD],
    ['the margins menu', setupMenu('margins', 'margins-narrow'), HELD],
    ['the columns menu', setupMenu('columns', 'columns-2'), 'two,two b; two,two b; line; line'],
  ]) {
    const got = [], values = new Set();
    for (const [i, fn] of SECTION_EDITS.entries()) {
      await on(a, async (ed, [content, url]) => {
        ed.commands.setContent({ type: 'doc', content });
        const { pageSetup } = await import(url);
        pageSetup.scope = 'document';
        pageSetup.apply({ margins: { top: 2, bottom: 2, left: 2, right: 2 } });
      }, [sectioned, SCOPE]);
      await alike();
      await c.waitForTimeout(700);
      await until(async () => !(await goneLine()), 12_000);
      const was = await setups();
      await caretTo(c, 'two b');
      await c.waitForTimeout(300);
      await way(async () => { await fn(); await alike(); await c.waitForTimeout(300); }, i);
      await c.waitForTimeout(300);
      const line = await goneLine(), now = await setups();
      const changed = Object.keys(now).filter((k) => now[k] !== was[k]);
      changed.forEach((k) => values.add(now[k]));
      got.push([changed.join(), line ? 'line' : ''].filter(Boolean).join(' '));
    }
    check(got.join('; ') === want && values.size === 1, `${what} stays with its section: ${got.join('; ')} (${[...values]})`);
  }

  // Switching collaboration off greys the other collab settings and ends the session: a joiner
  // is asked first whether to keep a copy, the starter, who keeps the document, just leaves.
  const switchOff = async (p) => {
    await p.click('.ribbon [aria-label="Settings"]');
    await p.click('dialog[open] .nav-item:has-text("Collaboration")');
    await p.locator('dialog[open] [role="switch"]').first().uncheck({ force: true });
  };
  await switchOff(e);
  const askedE = await e.isVisible('dialog[open] [data-notice="keep"]');
  await e.click('dialog[open] [data-cmd="collabDiscard"]');
  await switchOff(a);
  await until(async () => await a.evaluate(() => !window.__collab?.view()) && !(await a.isVisible('.session-group')), 5000);
  const endedA = await a.evaluate(() => !window.__collab?.view()) && !(await a.isVisible('.session-group'));
  await a.click('.ribbon [aria-label="Settings"]');
  await a.click('dialog[open] .nav-item:has-text("Collaboration")');
  const dimmed = await a.locator('dialog[open] .row.sub.dim').count();
  check(askedE && dimmed === 4 && endedA, `switching collaboration off ends the session, a joiner asked to keep a copy first (${askedE}, ${dimmed}, ${endedA})`);

  check(!pageErrors.length, `no uncaught page errors ${pageErrors.join(' | ')}`);
} catch (err) {
  check(false, `presence run threw: ${err.stack ?? err}`);
} finally {
  await browser.close();
  await relay.close();
  if (server) process.kill(-server.pid);
}
process.exit(failures.length ? 1 : 0);
