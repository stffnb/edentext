# Receiving what other apps share

The installed app stands in the share sheet of Android (and of Chrome on ChromeOS and Windows):
`share_target` in `public/manifest.webmanifest`, a form posted to `./share-target` with the
documents File ▸ Open takes, pictures, and text. iOS offers web apps no such place. Without a
service worker (a copy served over plain HTTP) the app cannot be installed, so nothing is offered.

## The way of a share

1. `shareFrom` (`public/sw.js`) reads the form, drops fields the manifest does not name, and keeps
   the rest as one entry of the `edentext-share` cache: at most 100 MB and 20 files each, three
   entries waiting. It answers with a page that moves on to `./?share=<id>`, not with a redirect:
   Chromium follows a worker's redirect to the network, which fails offline.
2. The page takes the entry once (`takeShare`, `import/shareTarget.ts`): `share` goes out of the
   address and the entry is deleted before anything is opened, so neither a reload nor a second
   window sees it again. Entries nobody took within an hour go at the next start.
3. `openShared` (`App.svelte`): a document opens through `applyImport` like any file, with its
   question about unsaved work, its password dialog and its messages; the first one where several
   came, and a notice names it (`tellOthers`, also for files dropped together). Text (title, text and address, pasted as plain text) and pictures go into an empty page at
   once; where there is a document they ask first (Insert, New document, Cancel).

An app that is started by a share begins with a new document, not with its last one
(`lastOfApp`, `storage/docScope.ts`). One that was open is reloaded in place: its document comes
back, and the text goes to the caret kept as the page was put away (`edentext-caret`, `editor/lastPlace.ts`).

## Trust

Any website can post a form to that address, and a worker cannot tell it from the system. So a
share is no more trusted than an opened file, replaces or changes a document only after a
question, and is limited in size. Should the browser have lost its worker while the app is still
installed, the form reaches the web server, which answers with an error; the next start of the
app registers the worker again.

`tests/dom/phoneApp.mjs` posts to the real worker from another origin, also without a network;
`tests/unit/share-target.test.ts` holds the manifest to what the app opens.
