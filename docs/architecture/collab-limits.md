# Limits in a shared session

What anyone holding a link may ask of the others, and what bounds it. Session design:
`collab.md`; the relay's own limits: `relay/CLAUDE.md`, `collab-relay.md`.

## Measured

Measured 2026-11-13 (Chromium) per sender
as one receiver sees it, from the soak (seeds 1–4, four writers and a reader: reloads, lines
cut and deaf, frames delayed), `session.mjs` without its forged-frame checks, and the join
bench (`collab-perf.md`, 25 pictures of 2 MB). Most seen from one sender:

| Kind | In 1 s | In 10 s | In 60 s | Run |
|---|---|---|---|---|
| `ASK` | 1 | 2 | 3 | session (redials, stalls) |
| `PULL` | 1 | 2 | 2 | session, soak |
| `WANT` (keys) | 9 | 25 | 25 | join bench; at most 3 keys a frame |
| `PING` | 1 | 2 | 2 | soak, session |
| `VIEWER` | 2 | 3 | 5 | soak, session |
| `ECHO`, `NOTHING` | 1 | 1 | 1 | soak, session |

Every message longer than 200 kB came from a writer that had answered a ping, or from the
sync's pulled peer; the relay held at most 2.5 MiB for a receiver (join bench).

## Per sender

Each client therefore takes these kinds from one sender (the relay's id, readers and writers
alike) only from a bucket per kind (`RATES` in `session.ts`): `ASK`, `PULL` and `NOTHING` 5 at
once and one more every 10 s, `PING`, `ECHO` and `VIEWER` 6 and one per 10 s, `WANT` 50 keys
and 10 a second; that is three to six times the most measured. A frame past it is dropped
unanswered, as are a `WANT`'s keys past it. A dropped ask leaves its sync without offers, so
one nobody answered starts over after 10 s although others' frames keep the line busy; a
dropped `WANT` key goes to the next client once that one sends nothing for 10 s. The buckets
outlive a client's going, so dialling again does not refill them; 32 senders are kept, the
oldest forgotten. Ever new ids would refill them, which the relay's `DIALS_PER_MIN` bounds.
A `PING` is answered only with a nonce of 16 bytes, so nobody gets a writer to sign
something longer of its choosing; the bucket bounds how many it signs.
A `PULL` naming the same state vector as the `ANSWER` still on its way to that sender is not
answered again; its next `ASK`, a new sync maybe on a new line, clears that. A `WANT` for a
picture still being sent to its asker is not answered twice, key by key (`pictures.ts`).
Unfinished messages and inflating are bounded per sender (`channel.ts`'s `limit`): 256 MiB
from a writer that answered a ping, the sync's pulled peer (whose first `ANSWER` comes before
its ping is answered) and a client asked for a picture; 8 MiB from anyone else, as the kinds a
reader sends are short. All senders together hold at most 320 MiB. A sender one of whose
signed frames failed its check gets none checked again (32 such senders kept): no writer's
frame ever fails, and checking a long one costs milliseconds.

## What stays open

By design or for later:

- A reader can fill the room with connections of its own, as `MAX_PEERS` counts readers too; the relay's limits per address (`MAX_CONNS_PER_IP`, `DIALS_PER_MIN`) soften that.
- Attributes inside a Yjs update are not checked one by one; what protects is the checks when rendering and the page's Content-Security-Policy.
- A session is ephemeral and its links final, by design: the relay stores nothing, so a session ends when the last tab leaves and cannot be reopened; both links hold as long as it runs, neither can be revoked or turned into the other, and nobody can be removed, since every writer holds the one signing key and every participant the read key. Locking someone out means leaving, starting a new session and sending new links; the share dialog says so under the links (`limitsHint`). Removing someone would take new keys for everyone else (a re-key frame sealed per remaining client), which needs clients told apart by keys of their own; outliving its participants would take a relay that stores, which is the reason against Yjs in `collab.md`.
- The relay is trusted with the order of frames and the sender id it stamps; it can neither read nor forge their content.
- A reader may replay a writer's signed frames, which pass their check: each costs the receiver a check and a no-op apply, unlimited so far.
- Half-received frames at the relay count toward no budget: up to `MAX_CONNS` × `MAX_FRAME` (`relay/CLAUDE.md`).

## Recording and its protection

Probed 2026-12-07 with a starter, two joiners and a reader on a relay of their own: the switch
and the lock reach everyone, a joiner's typing arrives recorded under its name, a late joiner
comes in locked, an undo leaves both alone, a reader's own change reaches nobody, idle nothing
is sent.

- The protection guards against mistakes, as in a file (`review.md`): every honest client
  refuses to stop recording, to accept and to reject until the password is given. A patched
  client holding the **write** link can clear `lock` or write unrecorded, exactly as anyone
  holding the file can strip the lock from it; nothing checks an update against the recorder.
  A **read** link cannot: the map changes only through signed updates.
- The password's unsalted SHA-256 reaches everyone in the session, readers too, as it already
  did inside the start file; a weak password can be guessed from it offline.
- Everyone in a session runs the starter's app version (a joiner of another is refused), so no
  client is there that does not know the map.

## Roles between reading and writing (not built)

Read-only is enforced by keys, not by the interface: a reader has no signing key, and every
writer drops what is unsigned. All writers share one key, and no receiver checks what a signed
update changes. A "comment only" or "recorded only" link that merely greyed controls would be
weaker than every role there is, so none was added. What a sound one needs:

- **Comment only.** A third key between the two: W gives C, C gives R, so three links. A
  commenter stays a reader of the doc and sends a request frame (new comment on a range as Yjs
  relative positions, reply, resolve), authenticated under C, bounded in length and rate as
  `SAY` is; one writer (the repairer) writes the mark under the commenter's listed name.
  Missing: the key chain, the frame kinds and their limits, the repairer's handler, a reader
  interface whose comment controls send requests, and the checks in `session.mjs`.
- **Recorded only.** Needs every receiver to check a suggester's update: applied to a copy,
  rejecting that author's changes must give the document from before. That is a check per
  update over the touched blocks, with its own key tier; until then shared recording under a
  lock is the honest-client form of it.

