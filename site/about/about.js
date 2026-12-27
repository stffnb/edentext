// Copyright © 2026 Steffen Becker. The product page's live editor and picture viewer.
//
// The editor comes in through the project's own helper, /embed.js, as a host would load it,
// once the page has painted and only on screens wide enough for it. Until the reader
// clicks it, the frame is inert under a click target, so the wheel scrolls the page and
// the editor cannot take the focus; Escape or a click outside hands both back to the page.
// The editor's "Powered by" link is inert with it, so a link of the page's own, to the same
// address without its query, lies on it meanwhile: the notice can be clicked and tabbed to at
// any time, and opens the editor, not this page again (the query forwards here).
const WIDE = matchMedia('(min-width: 760px)');
const demo = document.getElementById('demo');
const live = demo.querySelector('.live');
const target = demo.querySelector('.try');
const credit = demo.querySelector('.credit');
const root = document.documentElement;
let started = false;
let frame = null;
let returnFocus = false;

function start() {
  if (started || !WIDE.matches) return;
  started = true;
  const sample = fetch('/about/sample.odt').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`sample: ${r.status}`))));
  sample.catch(() => {});
  const limit = setTimeout(fail, 30_000);
  import('/embed.js')
    .then(async ({ EdenTextFrame }) => {
      if (demo.classList.contains('failed')) return;
      // The start screen paints in the page's theme and stays until the sample is in (awaitLoad).
      const editor = new EdenTextFrame(live, { locale: 'en', theme: root.dataset.theme, ai: false, dictation: false, awaitLoad: true });
      frame = live.querySelector('iframe');
      frame.inert = true;
      frame.tabIndex = -1;
      frame.addEventListener('focus', guardFocus);
      // The editor follows the page's theme switch.
      new MutationObserver(() => {
        editor.ready.then(() => editor.configure({ theme: root.dataset.theme })).catch(() => {});
      }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
      watchSplash();
      editor.on('saveRequest', () => save(editor));
      await editor.ready;
      clearTimeout(limit);
      demo.classList.add('framed');
      await editor.load(await sample, 'EdenText sample.odt');
      whenUp(() => demo.classList.add('loaded'));
      const watch = () => {
        watchEscape();
        watchCredit();
      };
      frame.addEventListener('load', watch);
      watch();
    })
    .catch(fail);
}

// Without the editor the reader gets the picture and a link to the editor, as on a narrow screen.
function fail() {
  if (demo.classList.contains('loaded') || demo.classList.contains('failed')) return;
  demo.classList.add('failed');
  live.replaceChildren();
  frame = null;
  for (const img of demo.querySelectorAll('img.shot')) {
    img.loading = 'lazy';
    img.src = img.previousElementSibling.getAttribute('srcset');
  }
}

// Save, as a host would handle it: the reader gets the document as a download.
async function save(editor) {
  try {
    const file = await editor.export('docx');
    const url = URL.createObjectURL(file);
    const a = Object.assign(document.createElement('a'), { href: url, download: 'EdenText sample.docx' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    await editor.markSaved(file);
  } catch {}
}

// The iframe turns visible in the animation frame that first paints its start screen, already in
// the page's theme, so the placeholder's background passes into it unchanged: the page's
// requestAnimationFrame callbacks run before the iframe is drawn.
function watchSplash() {
  const look = () => {
    if (!frame || demo.classList.contains('framed')) return;
    let up = false;
    try {
      up = !!frame.contentDocument?.getElementById('splash');
    } catch {}
    if (!up) return void requestAnimationFrame(look);
    demo.classList.add('framed');
  };
  requestAnimationFrame(look);
}
// Once the start screen has gone, the document is there.
function whenUp(done) {
  const look = () => {
    if (!frame) return;
    try {
      if (frame.contentDocument.getElementById('splash')) return void setTimeout(look, 50);
    } catch {}
    done();
  };
  look();
}

let notice = null;
function placeCredit() {
  const r = notice?.isConnected ? notice.getBoundingClientRect() : null;
  if (!r?.width) {
    credit.hidden = true;
    return;
  }
  const f = frame.getBoundingClientRect();
  const d = demo.getBoundingClientRect();
  const x = f.left + frame.clientLeft - d.left - demo.clientLeft;
  const y = f.top + frame.clientTop - d.top - demo.clientTop;
  credit.href = Object.assign(new URL(notice.href), { search: '' }).href;
  Object.assign(credit.style, { left: `${x + r.left}px`, top: `${y + r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  credit.hidden = false;
}
// The notice moves when the frame or what stands beside it in the status bar changes size.
function watchCredit() {
  const until = performance.now() + 30_000;
  const look = () => {
    try {
      notice = frame.contentDocument.querySelector('a.powered-by');
    } catch {}
    if (!notice) return void (performance.now() < until && setTimeout(look, 200));
    const resized = new frame.contentWindow.ResizeObserver(placeCredit);
    resized.observe(frame.contentDocument.documentElement);
    for (let el = notice; el && el !== frame.contentDocument.body; el = el.parentElement)
      for (const sib of el.parentElement?.children ?? []) resized.observe(sib);
    placeCredit();
  };
  look();
}
credit.addEventListener('pointerenter', () => notice?.style.setProperty('text-decoration', 'underline'));
credit.addEventListener('pointerleave', () => notice?.style.removeProperty('text-decoration'));

function activate() {
  if (!frame) return;
  demo.classList.add('active');
  frame.inert = false;
  frame.tabIndex = 0;
  frame.focus({ preventScroll: true });
  // The page and the editor share an origin, so the caret can go straight to the text.
  try {
    frame.contentDocument.querySelector('.tiptap[contenteditable="true"]')?.focus({ preventScroll: true });
  } catch {}
}

function deactivate(keepFocus) {
  if (!demo.classList.contains('active')) return;
  demo.classList.remove('active');
  frame.inert = true;
  frame.tabIndex = -1;
  returnFocus = keepFocus;
  if (keepFocus) target.focus({ preventScroll: true });
}

// An inactive frame keeps no focus, also when the editor takes it back by itself.
function guardFocus() {
  if (demo.classList.contains('active')) return;
  if (returnFocus) target.focus({ preventScroll: true });
  else frame.blur();
}

function watchEscape() {
  try {
    // Escape in the text returns to the page, and the editor does not see it (it would take
    // the focus back); in a menu or dialog it stays the editor's.
    frame.contentWindow.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !e.target.closest?.('.tiptap')) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      deactivate(true);
    }, true);
  } catch {}
}

target.addEventListener('click', activate);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') deactivate(document.activeElement === frame);
});
addEventListener('pointerdown', (e) => {
  if (!demo.contains(e.target)) deactivate(false);
});
// Keyboard focus that lands elsewhere on the page ends the session too.
addEventListener('focusin', (e) => {
  if (e.target !== frame && !demo.contains(e.target)) deactivate(false);
});

// After the first paint, so neither the helper nor the frame holds it up.
const later = () => requestAnimationFrame(() => setTimeout(start, 0));
if (document.readyState === 'complete') later();
else addEventListener('load', later, { once: true });
WIDE.addEventListener('change', start);

// The collaboration video: fetched once its section comes near, playing while at least a
// third of it shows, in the page's theme. With reduced motion the picture stays.
const clip = document.getElementById('clip');
const video = clip.querySelector('video');
const pause = document.querySelector('.cap .pause');
const still = matchMedia('(prefers-reduced-motion: reduce)');
let shown = false;
let stopped = false;

function setSource() {
  const theme = root.dataset.theme === 'dark' ? 'dark' : 'light';
  const at = video.currentTime;
  video.poster = video.dataset.poster.replace('{theme}', theme);
  video.src = video.dataset.src.replace('{theme}', theme);
  if (at) video.addEventListener('loadedmetadata', () => { video.currentTime = at; }, { once: true });
  sync();
}
function sync() {
  const run = shown && !stopped && !still.matches;
  video.autoplay = run;
  // A browser that refuses to play by itself leaves the play button to the reader.
  if (run) video.play().catch((e) => { if (e.name === 'NotAllowedError') setStopped(true); });
  else video.pause();
}
function setStopped(on) {
  stopped = on;
  pause.setAttribute('aria-label', on ? 'Play the video' : 'Pause the video');
  pause.querySelector('use').setAttribute('href', on ? '#play' : '#pause');
  sync();
}

if (!still.matches && 'IntersectionObserver' in window) {
  const near = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    near.disconnect();
    for (const img of clip.querySelectorAll('img')) img.setAttribute('aria-hidden', 'true');
    video.preload = 'auto';
    video.hidden = false;
    pause.hidden = false;
    setSource();
    new MutationObserver(setSource).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    new IntersectionObserver(([v]) => {
      shown = v.isIntersecting;
      sync();
    }, { threshold: 0.34 }).observe(clip);
  }, { rootMargin: '600px 0px' });
  near.observe(clip);
  pause.addEventListener('click', () => setStopped(!stopped));
  video.addEventListener('click', () => setStopped(!stopped));
  still.addEventListener('change', sync);
}

// Gallery: a click shows the larger picture in a dialog; without script the link opens it.
const dialog = document.querySelector('.lightbox');
const big = dialog.querySelector('img');
for (const link of document.querySelectorAll('.gallery a')) {
  link.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const img = link.querySelector('img');
    big.src = link.href;
    big.alt = img.alt;
    big.setAttribute('width', '2000');
    big.setAttribute('height', String(Math.round((2000 * img.getAttribute('height')) / img.getAttribute('width'))));
    dialog.showModal();
  });
}
dialog.querySelector('button').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => {
  if (e.target === dialog || e.target === big) dialog.close();
});
dialog.addEventListener('close', () => big.removeAttribute('src'));
