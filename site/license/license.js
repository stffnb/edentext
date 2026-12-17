// Copyright © 2026 Steffen Becker. The licensing page's contact dialog. A contact button
// stays a mailto: link; a plain click shows the address and the mail's text to copy instead,
// for a visitor without a mail app. Both come from the link itself, so they cannot drift.
const dialog = document.querySelector('.contact');
const title = dialog.querySelector('h2');
const address = dialog.querySelector('#contact-address');
const template = dialog.querySelector('#contact-template');
const mail = dialog.querySelector('#contact-mail');
const live = dialog.querySelector('[aria-live]');
let opener = null;

for (const link of document.querySelectorAll('a[data-contact]')) {
  link.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    const url = new URL(link.href);
    const body = (new URLSearchParams(url.search).get('body') ?? '').replace(/\r\n?/g, '\n').trim();
    title.textContent = link.textContent.trim();
    address.textContent = decodeURIComponent(url.pathname);
    template.textContent = body;
    dialog.querySelector('.details').hidden = !body;
    for (const el of dialog.querySelectorAll('[data-for]')) el.hidden = el.dataset.for !== link.dataset.contact;
    mail.href = link.href;
    live.textContent = '';
    opener = link;
    dialog.showModal();
  });
}

dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
// The content fills the dialog, so a click on the dialog itself is one on the backdrop.
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close();
});
dialog.addEventListener('close', () => {
  for (const button of dialog.querySelectorAll('.copy')) reset(button);
  opener?.focus({ preventScroll: true });
  opener = null;
});

const timers = new WeakMap();
function reset(button) {
  clearTimeout(timers.get(button));
  button.classList.remove('copied');
}
// Without the Clipboard API, or when it refuses, the text is selected to copy by hand.
function select(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  getSelection().removeAllRanges();
  getSelection().addRange(range);
}
for (const button of dialog.querySelectorAll('.copy')) {
  button.addEventListener('click', async () => {
    const source = dialog.querySelector(`#${button.dataset.copy}`);
    try {
      await navigator.clipboard.writeText(source.textContent);
    } catch {
      select(source);
      return;
    }
    reset(button);
    button.classList.add('copied');
    live.textContent = button.dataset.done;
    timers.set(button, setTimeout(() => reset(button), 2000));
  });
}
