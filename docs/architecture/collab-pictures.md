# Pictures in sessions

How a session moves pictures (`src/lib/collab/pictures.ts`); the overview is in
`collab.md`, the relay's side in `relay/CLAUDE.md`.

## Keys

A picture over 4 kB is named by its content key, `idb:<key>` as in autosave, and its
data-URI is held in memory (`imageStore.ts`). So are the file's own metafile behind a
converted picture (`original`), a chart's large parts (`object`, each as a data-URI of its
bytes) and a picture bullet's pictures: `mapSrcs` reaches them at any depth, and the
picture's node view asks for its own. A bullet drawn before its picture came gets it as a
node decoration. Moving, resizing or undoing it then moves only the key; the bytes travel
once to each client. "Pictures missing" counts pictures, however many keys each lacks
(`lacking`, in the body and the stores); a font nobody here has is counted apart, in its own words.

- **Body.** The plugin keys every picture a transaction brings in the same dispatch,
  before the sync plugin writes the fragment. A drag deletes and inserts the node, which
  now carries only its key. Leaving puts the pictures back, outside the history.
- **Stores** (headers and footers, any `StateStep` value; all in the map from the start, the
  zones through `shareZoneValues`, else a joiner had them without pictures): `attachYjsUndo` takes a codec
  that packs every `src` written into the map `state` and unpacks what comes out. The
  app's stores keep the pictures themselves, so export, autosave and print read them
  as outside a session. A store's picture new here goes to all like the body's; the
  starter's are held at binding and sent to nobody. A key not held yet is asked for; when it comes, every store naming it is put into effect again
  (`refresh`), after an open zone's own edits went into the map.

- **Start file.** `startSession`'s file (`meta.snapshot`) leaves every picture over 4 kB
  out, in body and stores alike (`mapSrcs` keys them, the exporter drops a keyed picture):
  the joiner's body and stores come from the shared doc, which names each by key with its
  size, so text shows at once and the pictures are asked for like any other.
- **Fonts.** The start file carries no embedded font either: `meta.fonts` names each by its
  content key (`collab/fonts.ts`, a data-URI of its bytes, held like a picture), a joiner draws
  its text in a fallback face, asks for the fonts ahead of the pictures and registers them as
  they come; a save waits for them as for pictures. A face runs from tens of kB (a subset) to
  0.4–0.8 MB (Liberation Serif, Arial, a whole face as LibreOffice embeds it), four faces a
  family, a CJK face over 10 MB; none of the private test documents embeds one.
- **Leaving.** Others still loading pictures from this tab (`serving`, its answers not yet
  sent) make leaving and closing the tab ask first; a kept copy that lacks pictures says how
  many and is kept only when confirmed, with grey boxes in their place.
- **Saving, printing, PDF, copying** with pictures still on their way wait for them
  (`untilHeld`) under the notice "Pictures are still loading…"; only one nobody here has
  stops them (`picturesPending`). A copy or cut goes to the clipboard once they came.

## Wire

- `PICTURE` `[to][key length][key][head length][head][body]`: a base64 data-URI goes as
  its head (`data:image/png;base64,`) and its decoded bytes, a quarter less than the
  text. One that is not base64, or whose base64 would not encode back the same, goes as
  text with an empty head. Neither: the sender lacks it. The receiver takes a picture
  only under the key its data-URI gives.
- A new picture goes to everyone (`to` 0), unless nobody else is in the room: whoever comes
  asks for it. `WANT` and its answer go to one client, and the relay passes them to that
  client alone. A `WANT` gets each key it names once, one picture per task, queued through a
  message channel (`utils/task.ts`) as the bulk lane is, since a hidden tab holds timers back
  up to a second per ask (all 25 pictures came 5 s later from a hidden host); one from a
  client that was there when the picture went to everyone waits for that, which its edit
  overtakes, instead of sending the picture twice, up to 10 s after its last part left (the
  parts may still be on their way) unless the relay says that client left. Every client that
  got the picture so holds such asks 10 s after it came, as the asker may have asked it
  before the parts reached either; nor does a client ask one whose message in parts is still
  coming in to it, which may be that picture.
- Pictures travel in the channel's bulk lane (`channel.ts`): parts sealed one at a time
  (WebCrypto off the page's thread where it exists) and sent only while the socket holds less
  than 128 kB (4 MiB in a hidden tab, whose timers wake once a second). The relay says how
  many bytes of each sender arrived (`got`); from that the lane measures the uplink's rate and
  shortest round trip and keeps no more than 150 ms of pictures beyond the round trip in
  flight, in parts of half that (32–256 kB), since browser and system buffers below the page
  would otherwise hold seconds of them. Edits, carets, pings and the sync go first, so a
  keystroke waits behind at most that. A receiver the relay calls `slow` gets no part until it is
  `drained`; messages to others go on meanwhile, each receiver's in order.
- A missing picture is asked of one client at a time, at most three per client and those
  nearest the viewport first (`distanceOf`, where its grey box shows), all keys for it in one
  frame; each that arrives, and each scroll, asks for the next nearest. One whose client sends
  no picture or part for 10 s is passed over, and once every client was asked, those that did
  not say they lack it are asked again; an ask repeated while its answer waits to leave is not
  answered twice. A lack means "not yet": the
  key stays wanted, and is asked again of a client newly confirmed (its awareness answered
  a ping) and of one that lacked it and since got it. That client remembers who asked
  (256 keys) and tells them so (`HAS` `[to][from][keys]`, signed); it does not send it unasked,
  so nobody gets a picture twice. The grey box shows while a picture is missing; the note
  only once every client the relay counts is known and none has it, and it goes when the
  picture comes.
- When a client's line ends, the relay says `gone` with its id, and the others drop its
  awareness and the answers queued for it at once, so no ask waits on it. A client on a new
  line sends its awareness with a new clock, which the others take back, drops the messages
  half come on the old one and asks for every picture it still lacks again.

## Kept over a reload

A joiner or reader keeps every picture it holds in IndexedDB (`collab/pictureStore.ts`,
database `edentext-session-pictures`), under the room id the relay knows and the content
key, as the data-URI; the starter's are in its document. Before asking for a picture it
looks there, and takes what it finds only under the key its data-URI gives, as from the
wire; after a reload the pictures it had come from there and nothing is sent again.

- **Deleted** when this client leaves (both choices of the dialog, before the tab reloads),
  on app start for any entry stored over three days ago (a tab closed without leaving), and
  oldest first once all pass 300 MiB of data-URI text. Each entry's id carries its room,
  key, time and size, so the sweeps read the ids only.
- Without IndexedDB (a private window, storage blocked) every call fails quietly and the
  pictures come over the line as before.

## Measured

Big documents (joining, typing while pictures go out, the relay's buffer): `collab-perf.md`.

Chromium, 2026-11-10, 1.73 MB JPEG in `13-images`, bytes per client, before keys in
brackets: insert 1.73 MB (same); five moves 2 kB (1.73 MB each); the mover's doc after
them and a delete +1.2 kB (3.48 MB); a start picture, in the start file only, 1.31 MB
(3.04 MB); a late joiner 1.75 MB, the others too. Those were base64; as bytes a
picture costs three quarters of that, and each `WANT` answer reaches only the asker.
