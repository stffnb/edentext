# @edentext/embed

Puts the [EdenText](https://github.com/stffnb/edentext) editor into your page and drives
it: load a document, export `.odt`, `.docx` or `.pdf`, react to Save. Serve the editor
itself from your own server with [`@edentext/app`](https://www.npmjs.com/package/@edentext/app).

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext
```

```js
import { EdenTextFrame } from '@edentext/embed';

const ed = new EdenTextFrame(document.getElementById('editor'), { user: 'Jane Doe', ai: false, awaitLoad: true });
await ed.ready;
await ed.load(await (await fetch('/files/42')).blob(), 'letter.docx');
ed.on('saveRequest', async () => {
  const file = await ed.export('docx');
  const stored = await fetch('/files/42', { method: 'PUT', body: file });
  if (stored.ok) await ed.markSaved(file);
});
```

`markSaved(file)` says which export is stored: what the reader typed since then stays unsaved, and
`dirty` stays true. Do not call it when storing failed.

The container needs a height. `url` points at the editor, `/edentext/` by default; the
other options are `user`, `locale`, `theme`, `chrome`, `ruler` (`false` hides both rulers), `name`, `accent`, `ai`
(`false` keeps document text away from AI providers), `spelling` (`false` switches the spell check off)
and `defaults` (starting values for the reader's own settings, such as `{ unit: 'in', zoom: 'pageWidth' }`).
`theme` and `locale` given here hold from the start screen's first frame. If you call `load` right after
`ready`, pass `awaitLoad: true` too: the start screen then stays until that document is in (sent within 10 s, then 30 s at most),
so nobody sees an empty editor first. The full protocol is in
[docs/architecture/embed.md](https://github.com/stffnb/edentext/blob/main/docs/architecture/embed.md).

## Showing a document without editing

`readOnly: true` shows the document and takes no changes: an older version, a signed contract, a
reader without write access. Scrolling, zooming, searching, copying and printing still work, and so do
your `load` and `export`. Switch it while the editor is open, without a new iframe:

```js
await ed.configure({ readOnly: true });
await ed.load(oldVersion, 'contract.docx');
```

Load the old version only after `configure` has resolved, and the other way round on the way back. What
the reader had changed before stays unsaved, so ask about it first. This locks the interface and is no
access control: check on your server who may change a file when it is stored.

On the element it is the attribute `readonly`, in React the prop `readOnly`.

## Custom element (Vue, Svelte, Angular, plain HTML)

```html
<script type="module">import '@edentext/embed/element';</script>
<eden-text user="Jane Doe" ai="false" style="height: 80vh"></eden-text>
```

Methods (`load`, `export`, `markSaved`, …) are on the element; `dirty`, `saveRequest`,
`warning`, `ready` and `error` arrive as DOM events with the message in `detail`.

Vue and Angular need to be told that `<eden-text>` is not one of their own components.
In Vue that is a compiler option; a template `ref` then reaches the methods, and
`@ready` or `@saveRequest` the events:

```js
// vite.config.js
vue({ template: { compilerOptions: { isCustomElement: (tag) => tag === 'eden-text' } } })
```

In Angular, add `CUSTOM_ELEMENTS_SCHEMA` to the `schemas` of the component that uses it.

## React

```jsx
import { EdenText } from '@edentext/embed/react';

const ref = useRef(null);
<EdenText ref={ref} user="Jane Doe" ai={false} style={{ height: '80vh' }}
  onSaveRequest={async () => {
    const file = await ref.current.export('docx');
    await upload(file);
    await ref.current.markSaved(file);
  }} />
```

## License

MIT, see `LICENSE`: use it in an application under any license. The editor it drives is
a separate program under the AGPL-3.0-only with additional terms; showing it in your
page does not put your own code under the AGPL. See the license section of
[`@edentext/app`](https://www.npmjs.com/package/@edentext/app).
