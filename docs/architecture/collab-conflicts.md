# Concurrent edits

What two clients end with when each does one thing to the same paragraph, table, recorded change
or comment before hearing of the other's. `node tests/collab/conflicts.mjs` (in `test:collab`) runs
every pair below; its expected values are today's behaviour, so a change to any of them fails the run.

## Why it happens

Yjs merges text character by character, but y-tiptap cannot move or retype a node: a block
that changes type (heading, list item), moves, joins another, or a table rebuilt (merge,
sort) is deleted and inserted anew, a copy of the text its author saw. Text the other client
types into the deleted element at that moment stays in it and would be gone. An inline node
(footnote anchor, picture) or Enter splits the paragraph's `Y.XmlText`; the part after the
cut is a new one, so text typed there would stay at the cut. Attributes (style, alignment,
indent, marks) change in place and keep everything; y-tiptap writes no node's marks (a
formula's font size), so `editor/yjsMarks.ts` writes them as the attribute `_marks`, one JSON
string on a copy the editor never sees, and the wrapped `schema.node` reads them back: last
writer wins per node, an undo takes back its own. A null y-tiptap leaves out too, so a null
whose attribute has another default (a box without fill) is named in `_nulls` alike. Three mechanisms handle what follows.

### Rescue (`editor/yjsRescue.ts`)

After each update from another client, each client looks for its own text the update took
away (its block deleted) or left behind (the text on both sides gone, the run still there)
and puts it where the update put the text around it, only where the update clearly rebuilt
that text: in the update's new text, each side of the run's 40 characters of context
matches whole or up to where that text starts or ends (a cut), one side whole, at least
eight characters (fewer where the context is shorter), one of them new. A replacement's
text (typing or pasting over a selection) matches only by chance and in part, so the run
stays deleted with the text it replaced. A text the update rewrote in place (a sort) counts
one side gone at its start or end. A block of nothing but the client's text goes beside
the rebuilt block that held what stood beside it. No match, no move.
**What the author knew** (`editor/yjsKnown.ts`): an update names every item its author deleted, a deleted block's text included. `applyRemote` reads that before Yjs merges it with what goes here along with the block, so text that went unnamed was still on its way when the author wrote: exactly that is rescued, however long the line was down, and a client's own text the author deleted on purpose is not. Nor is text left behind that the author knew: it stands where they put it, and whoever knew one letter of a client's write knew the whole write. Its place is beside the copy (`redone`, collab.md, Moves) of the character next to it, followed on over later updates; the match by text serves only where there is none. Text arriving in a block already gone counts as unread; a sync's `ANSWER` and `UPDATE` (`encodeState`) leave it unnamed, as its writer may hear of the block only there.

Only the author of the text moves it, so nothing races. The move runs in a microtask, after the repairer's write of the same update's repairs (Yjs calls the observers that queue it before `afterTransaction`); elsewhere it is rebased past the overlay like any local edit. Not while an input method composes (it waits for `compositionend`). Each part of the run typed in one undo step goes in a transaction of its own outside the history, and only the items it wrote into the target text (or the block it made) join that step: undoing the newest step takes its part alone, and nothing else joins it. The left-behind run is then deleted, and a block an undo kept only for it (the deleted block still held another client's text) is dropped in a transaction of its own: y-tiptap writes a multi-block change as a rebuild of its neighbours. The caret moves along. Own text means this client id's: text typed before Yjs reassigned the id, or in an earlier session, is no longer rescued; another client's text that this client's undo or redo put back stays the other's (below).

### Formulas (`editor/yjsFormulas.ts`)

A formula names cells by place, so the text one client writes holds only among the rows it saw. Each client keeps, per formula cell, the shared cells it was written among (`Frame`) and where the cell held each text before. After another's update the repairer alone writes a formula anew (`movedRefs`) where its own text won or the other's was written without having read it (the Yjs `origin` chain); a formula whose author had read the last one stays as written. After an undo or redo its own client does, each restored text read in the rows it last stood among. A row written anew is followed through `redone`, else by its text. Not covered: a range one client changes by hand in the same moment as the other moves rows keeps its old cells; a row both move at once ends twice, its copy with the other's formula.

### Repairs (`editor/yjsRepair.ts`)

y-tiptap applies another client's update (or an undo) inside its mutex, so what the plugins'
`appendTransaction` repairs after it (table cells, note sections, order and numbers, list
starts) is not written. Every client draws it; one, the **repairer**, writes it. The others
keep it as an overlay: the plugin `collabRepair` holds the shared doc as this client knows
it (`base`), and y-tiptap's write after a local edit gets `base` with the edit's steps
moved onto it (rebased as `prosemirror-collab` does), never the overlay. The repairer's
version arrives as an update, the redraw takes the overlay away and nothing is left to
repair. So each repair is written once, under a real client id, in a transaction of its
own (`REPAIR_ORIGIN`, outside every undo stack), and per-client inputs (notes counted per
page from one's own pagination) stay local instead of answering each other.

- **Who repairs.** In a session the client bound longest: `rank` in the awareness, 0 for
  the starter, one past every rank a joiner sees, the id breaking ties. The role moves only
  when its holder's awareness goes; the next one then writes what it holds. Alone, and in
  the scripts' pairs, the first client. A client goes from everyone's awareness when the
  relay sees its line end (`gone`); a presence merely late (a busy tab) drops no one, as
  that would leave two clients repairing until it comes.
- **An edit into the overlay** (typing in a cell only the overlay pads) cannot be moved
  onto `base`, so it is **held** (`held` in `collabRepair`): drawn at once, with every later
  edit of this client behind it in order, but not written. After the next redraw the held
  steps are moved onto the new doc: written if what they reached into is shared now, held
  again if not, dropped with `collab: edit inside a repair not yet shared, lost` where they
  no longer fit, and a notice beside the status bar tells the typist (`dropped`). A client that becomes the repairer while holding writes the repair under
  `REPAIR_ORIGIN` and its held edits as its own, undoable. Writing a held edit at once
  would bring the repair twice; holding it keeps one writer per repair and the caret where
  it was. A repair after one's own edit is part of that edit, as alone. So is what fills a gap this client's undo or redo left (a cell in a short row, the paragraph under a last table), whoever writes it (`addsFill`): the next redo takes it out.
- **Rows with formulas.** A row that comes or goes shifts the formulas below it. The rows are written first with the formulas and results they had (`formulasAs`), then the formulas: written together, each row differs, an equal empty row further down is taken for the new one, and every row between is rewritten as its neighbour, so what the other types there lands a row off.
- **Moves.** A move is a rewrite in Yjs, so the notes plugin moves as little as it can:
  the fullest note section stays, the others' notes join it, blocks past it go ahead of it,
  and anchor order keeps the longest run of notes already in order. A note that comes or goes is written before the numbers it shifts (`numberedAs`), or every block behind it would differ and be matched to its neighbour's. What is typed into a
  moved note meanwhile is the rescue's.
- `holdsForeign` (the undo's delete filter) counts another client's text and inline
  objects, not its empty elements, so a padding cell keeps no row of an undone insert.
  Yjs puts what an undo or redo restores back under the undoer's id; `Authors` follows
  each restored item's `redone` copy and keeps the copy's range as its author's, so a later
  undo (an Enter before a rebuilt block) still leaves the other's text in place. Yjs restores
  an item only into its parent or the parent's `redone` copy, which only the client that made
  it knows; where an undo cannot put back another's text its step copied (the part after an
  inline node or Enter), it keeps the copy as the other's (the other undid and redid typing).
  An undo that takes the last items of a list or table whose others another
  client took out takes the emptied element along (no empty one fits the schema, and the
  binding would pause everywhere); one leaving a parent holding a misfit keeps its item.
  Yjs merges adjacent copies into one item and, following a copy, deletes to the item's
  end; the filter first splits at the copy's end, so undoing a tab typed just before the
  other's text, both restored by an undone rebuild, takes the tab alone.
- The last anchor of a note that holds another client's text survives its author's undo, as the notes repair would drop the note,
  and that text, without it. So does the block, list or table it came with. An element that stays keeps the attributes it was made with, and its place in the text (`planPop`). `yjsAlign.ts` puts notes, anchors and pictures in at their place, as y-tiptap would write one over its neighbour. A block written as another kind (a heading, a list around it) goes right behind the one it replaces: y-tiptap puts it before whatever was deleted there, and what the other had deleted or joined away came back on its wrong side. A block or row that moved past others (sort, drag) goes and comes whole there; `linkMoves` pairs it with its equal, so an undo finds the other's typing in it, and does not bring back a row the other deleted. A paragraph goes back with all its parts, letters, notes and formulas alike; what the other split off behind it (Enter) follows as its own paragraph (`moveSplit`). Text whose block the other took out stays where it is; a block the other made one of another kind (a heading) goes back to its place as that (`moveTurned`). What the other put into a copy left empty (a cell whose text was cut before the rows were sorted) goes back with it (`moveFilled`); an empty cell is linked like a full one. Where the step wrote its copy in the original's place (a list) and the other has moved that since, the paragraph comes back where it stands now (`inPlace`).

A table row longer than most loses empty cells past that width (`tableRepair.ts`) before
prosemirror-tables' `fixTables` pads the short ones, so a column undone after another's row
went in leaves no extra column. The notes plugin runs its passes to a fixed point in one
appended transaction: ProseMirror hands a plugin's appended transaction to the other
plugins only. The document admits note sections anywhere (`extensions.ts`), so two first
notes added at once make two sections Yjs can hold and the projection keeps.
**Emptied containers** (lists, tables, a text box) stay in the projection where the schema fills
them (`fillOf`); the repair plugin, ordered first, appends the fill (`fillShort`): never a deletion,
so a third client's item stays, unless all entries were selected and the container went whole. A note section whose last note goes, by whomever, stays in the shared document, undrawn (`shared` in `yjsRepair.ts`): another's new or restored note goes into it.

`collab-repair.test.ts` relays three clients' conflicting edits (a column and a row, two first footnotes, typing) in
random orders: one doc everywhere, the repairs in it once, and nothing written by any client but the repairer after
its own edits; emptied lists and tables (also with a third client adding) end unpaused, equal and complete. Typing
into a cell only the overlay pads shows at once and arrives once, whether the repairer writes or B takes over from one
that is gone; B's undo takes back the text and keeps the cell.

### Binding guard

Shared content that does not fit the schema, and that no fill repairs, pauses the binding
(y-tiptap's `onInvalidContent`) instead of y-tiptap deleting it: no edits, no writes,
`collab: paused`, until an update fits again (`collab: resumed`). `YjsUndo.onPause` tells
the session: the status bar's session button reads "Editing paused" and its dialog adds a
notice, both gone on resuming. A caret position y-tiptap cannot restore would lose the
update to a throw: `attachRepair` wraps the binding's observer, and a `RangeError` there
redraws from the fragment (`collab: caret not restorable`); a redraw that is not the
fragment's projection, or not valid, pauses the binding. The soak run counts redraws and
fails on a pause; `session.mjs` puts an unknown element into the body and sees both notices.

### Restored items (`editor/yjsRedo.ts`)

Yjs 13.6.33's undo traces a restored item's left and right neighbours separately through the copies earlier undos made
(yjs#823, open). After a copy was split, both can reach one item, so the restored item gets an origin right of its
right origin: the undoing client placed it after `left`, every peer and a reload of its own state elsewhere. A's undo
of a join after a split's undo gave `…lazy dog.` on A and `…lazy og.d` on B, the same state vectors and delete sets,
with `gc` off too. `yjsRedo.ts` wraps `Item.integrate` in undo transactions: if `right` is not reachable from `left`,
the item goes directly after `left` (the fallback proposed upstream, PR #795), which every replica decodes alike.
**Copies cut up or collected.** Yjs goes on behind the item a neighbour's copy starts with, so once an edit had cut that copy up, a restored letter came back in the middle of it: `alignBeside` (`yjsMoves.ts`) first cuts the texts a step restores in, and their copies, to equal parts. The trail of copies can also end at a `GC` struct, where Yjs threw in the middle of the undo and the step was lost: nothing keeps a copy of text no step holds, and clearing the redo stack lets go of all a cleared step's items stood in. `keepSteps` keeps what the steps left still need; `yjsRedo.ts` gives `GC` the fields the neighbour traces read, so they pass on; `dropLost` (`yjsRestore.ts`) takes out of a popped step what stood in a collected paragraph, and the rest goes back.
**Undoing a move (`editor/yjsRestore.ts`).** An Enter, a join or a heading deletes text and writes it again, so its undo restored the originals even where the other client had since undone, redone or deleted the copy: that text came back, doubled or at the paragraph's end. Each step on the stacks knows its copies (`Copies`). Only a step another's change reached is repaired so (`reached`, `yjsTouched.ts`): it wrote or deleted another's text, or a remote change, or a repair after one, has since touched a block it worked in, or an element it deleted text from is gone for good; every other step goes back by Yjs alone. A pop (`planPop`, inside its own transaction) moves back what still stands in them, whoever's text; does not restore what others took out; leaves what they moved on (their own Enter inside it); takes along what came to stand among the copies (`carryAlong`); moves an element the other put among them, with all behind it, to the same place in the block that comes back (`moveParted`), as well as the bounds of the other's marks (a comment, a bookmark, a recorded change) and what the other set on the block (`keepAttributes`); and restores text and paragraphs beside where their neighbours stand now (`placeRestored`, `placeElements`). `linkRestored` recognises another's restored text by the deleted original it is written before, two letters or more. Typing goes directly behind the live letter before the caret, not past deleted text there (`yjsRedo.ts`); a rescue's or repair's write keeps Yjs's place, so what an undo restores there stays before it. Text split by the columns flow alone still goes back, and a part the flow split off goes once empty, also one an undo had brought back (`Moves.restored`); a block another removed once this client had emptied it is made anew for its text (`revive`), also where the step itself had made the text in it: a redo of a move would otherwise only take the text away. What the rescue writes again stays with its step, and it also moves text this client's own undo put back. Known loss: B undoes the Enter that made a paragraph while A, at the same moment, redoes typing in it; the redone text can go with the paragraph. `collab-undo-moves.test.ts` holds the sequences. A table the other typed in stays when its insertion is undone; the paragraph behind it then goes back behind it on a redo, as the table parted the two before (`apart`), and the empty paragraph written under such a table at the document's end belongs to the undo (`addsEnd`), so the redo takes it out. A copy its own step had deleted again (a heading made and deleted at once) is no copy to a later pop: a redo waited for it to come back and kept the text. A copy goes only once its original stands again (`isBack`): Yjs also restores into a deleted block, so a paragraph whose list or cell is gone comes back beside its text. **What has no place yet.** What a client deleted from an element another then took out cannot go back, and Yjs spent the undo on nothing. It waits (`homeless`) and goes in once that element is back (`bringHome`, in a transaction of its own; the step takes it along). What the step had typed or rewritten beside it leaves then, text it moved there from elsewhere stays, and a note waits for its anchor. **What another's undo put back** is a new block to everyone else: undoing one's own list around it wrote the text a second time. `linkRestored` (`yjsMoves.ts`) links a block that came back whole, with its text, marks and attributes, to the deleted one it stands before; `keepOwn` keeps a deleted block holding this client's text from being collected until then. Its rescue stays with the client that undid. Two clients rebuilding one paragraph at the same moment still leave it twice. Where an earlier step of the same client then restores the original of a waiting copy, that one goes back with what held it and the copy waits no more (`planPop`, `release`). A block this client moved after the other's sort stays where the other's undo of that sort put it back (`putBack`): it already stands where it stood before both. A block the other wrote again (a heading, set or undone) counts as the one it was when a sort or move beside it goes back (`standIn`). One the other only parted with an Enter goes back to its place all the same, and undoing that Enter follows it there (`revive`).

**Undoing a mark (`editor/yjsFormats.ts`).** Bold, a colour or a comment is two bounds around the text. Another's Enter, note, picture or typing writes bounds anew (the part behind a cut is a text of its own), which the first client's undo does not know. So a step also notes which letters it formatted and how; once Yjs has put back and deleted all, in the same transaction (the manager's `currStackItem`), `carryFormats` gives the letters that still have the step's mark the one before, with what was typed beside them since, wherever they stand. Letters the step left as they were keep the marks they had before the pop (`unchanged`), and text that goes back to its original keeps those of its copy (`keepFormats`), so undoing an Enter does not bring back a mark its author has taken off meanwhile.

## Matrix

Columns as the test checks them. **same**: both docs and fragments equal. **valid**:
`doc.check()`, rectangular tables, notes numbered 1…n. **clean**: applying the other's
update did not throw. **kept**: B's text at its place (A's deliberate deletion excepted).
**quiet**: no update after the exchange but the repairer's (A's) one. **undo**: A's undo
leaves both at B's doc alone (in the B's undo rows, B's undo takes its last step alone).
`~` varies between runs. Measured 2026-11-10, Chromium; Before is R3's measurement.

| A | B | same | valid | clean | kept | quiet | undo | Before |
|---|---|---|---|---|---|---|---|---|
| types elsewhere in the paragraph (control) | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | – |
| splits it before B's place (Enter) | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | kept ✗ |
| splits it behind B's place | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | – |
| joins it to the one before (Backspace) | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | kept, undo ✗ |
| makes it a heading / a heading a paragraph | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | kept, undo ✗ |
| makes it a list item, indents / outdents it there | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | kept, undo ✗ |
| other paragraph style, alignment, indent | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | – |
| drags it below the next one | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | kept, undo ✗ |
| types over the end of the one before and it | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | text injected |
| pastes over the end of the one before and it | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | – |
| makes it a heading / splits it; B's undo | types twice | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | – |
| deletes it whole | types | ✓ | ✓ | ✓ | (✓) | ✓ | ✗ | accepted |
| puts a footnote / a picture in it | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | kept ✗ |
| comments a word / Replace All of a word | types | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | – |
| inserts a column | inserts a row | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | same ~, quiet, undo ✗ |
| deletes a row / a column / the table | types in it | ✓ | ✓ | ✓ | (✓) | ✓ | ✗ | accepted |
| merges two cells | types in one | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | kept, undo ✗ |
| merges cells | merges overlapping ones | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | same ~, kept ~, quiet, undo ✗ |
| widens a column | inserts one | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | – |
| sorts the table, paragraphs, a list | types in a cell, a paragraph, an item | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | kept ✗ |
| accepts / rejects a change, accepts all | types in it / records | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | – |
| deletes a comment / edits an answer / resolves it | answers it / deletes another / types in it | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ / ✗ / ✓ | undo ✗ / – / – |
| comments a change / renames a bookmark | the same, otherwise | ✓ | ✓ | ✓ | ✓ / ✗ | ✓ | ✓ / ✗ | – / kept, undo ✗ |
| updates the TOC | edits a heading | ✓ | ✓ | ✓ | ✓ | ~ | ✗ | accepted |
| adds the document's first footnote | adds one before it | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | clean, kept, quiet ✗ |
| adds a footnote (one exists) | adds one before it | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | quiet, undo ✗ |

## Accepted

- **Delete vs typing** (paragraph, row, column, table, typing over a selection that ends in it): the
  deletion was meant; B's caret lands in the next block, which shows it. A's undo restores the old content without B's typing.
- **One comment, or one change's comment, changed on both sides:** a mark per version is left on its text, which
  `mergeCommentVersions` merges (every answer kept, so a deleted one or comment comes back), `mergeRevisionVersions` too (the longer comment).
- **TOC:** the index shows the heading as it was when A updated, as it would alone; an
  update still running when B's edit arrives takes it in (one more update, so quiet varies).
  An index update is off the undo stack alone too.

## Limits

- **Undo after a rewrite, what remains:** A deletes B's text and undoes it: B's undo takes the text along (`keepOwn` keeps it from being collected, `linkRestored` links it), but not a single letter, which may as well be typed. Where B undoes its typing while the text is deleted, A's undo still brings it back, as A cannot know (a word cut and pasted then stands twice). Steps under way at the same moment can still double text, leave some behind or, rarely, lose it (typing in a paragraph the other rewrites and then deletes from), equal on both sides: B deletes letters while A's Enter or join is under way (the letters stay, and B's undo adds them again), or both split one paragraph. B undoes typing that A had split off into a line of its own: A's emptied line goes too.
- **A mark set by both on the same words** is one mark: the first undo takes it off for both. Text deleted while another's undo took its mark off comes back with the mark.
- **A bookmark renamed on both sides** keeps both names, its references following one: it has no identity
  but its name, and two bookmarks over one range are real (a hidden `_Ref` beside the user's), so none merge.
- **Overlapping merges** keep every text and settle on one rectangular table, but A's undo
  cannot give back B's merge of a cell A's merge deleted.
- **Two rebuilds of one block at once** (both make it a list item, say) leave a copy
  each, with the text in it; an undo takes back its maker's copy and leaves the other.
- **Rescue placement** is by text: where the update's new text repeats the run's
  surroundings more than once, the first best match wins.
- **Typing over a range the other client's paste rewrote in place:** y-tiptap writes the pasted paragraph into the old one by a prefix/suffix diff, so B's typing is not deleted but stays where Yjs merges it among A's new characters (`TZedwo lazy days.`), as with any concurrent typing into a replaced range. The rescue leaves it there.
- **Waiting for the repairer.** Until its version arrives (one relay round; once the relay sees its holder's line end, up to awareness's 30 s if the relay still counts a frozen tab) an edit inside the overlay is held: shown, not yet sent, and this client's later edits wait behind it.
- **Derived values read from a client's own state** (notes counted per page, a cross-reference's page, from that client's pagination) can differ between clients: the shared doc holds the repairer's, each editor shows its own, and a client's edit writes its own with it.
