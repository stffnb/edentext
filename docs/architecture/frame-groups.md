# Several frames: selecting, aligning, grouping

Covers `src/lib/editor/frameSelection.ts` and the arrangement half of `image.ts`
(`moveFrames`, `arrangeFrames`, `startGroupMove`), and groups (`frameGroup.ts`). Frames
themselves are in `frames.md`.

## Picking several frames

**Shift+click** on a picture, a text box's ring or a shape adds it to the frames already
selected, or takes it out again (`shiftPickFrame`, called first in the picture's and the
box's own mousedown; a click handed on to a frame behind the text carries the modifiers
along). With no frame selected yet, Shift+click selects as a plain click does, so Shift
keeps extending a text selection.

The selection is a `FrameSelection`: one `SelectionRange` per frame, so every command that
walks `selection.ranges` sees each frame and nothing between them. Deleting removes the
frames and keeps the text around them, copying takes only the frames, and one frame left is a
plain `NodeSelection` again (`FrameSelection.of`). The DOM selection is hidden and each frame
is outlined dashed by a node decoration (`frame-multi`, `editor.css`), without handles.
Mapping tries the frame's start leftwards first: an attribute change replaces a picture
leaf whole, and its start mapped rightwards lands on the replacement's end.

Moving them together:
- **Arrow keys** move every selected frame that is not in the line by the same step
  (`nudgeFrame` over `selectedFrames`); a float still stays inside its column.
- **Dragging** one free (run-through or page-anchored) frame of the selection moves them all by
  the pointer's distance on release; only the one under the pointer follows live
  (`startGroupMove`). A press without a move picks that frame alone. A float in the
  selection re-anchors as usual and picks itself alone.
- The right-click menu on a selected frame keeps the selection and offers cut, copy, delete
  and Align.

## Align and distribute

Layout ▸ Arrange ▸ Align (the island's Layout tools the same; command search `alignObjects-*`)
and the context menu run `arrangeFrames(how)`: left, center, right, top, middle, bottom lines
the frames up on the edge or middle of their common bounds; horizontal and vertical spread
them at equal gaps between the outermost two, which stay (`arrangeMoves`, pure, in
`frameSelection.ts`). Aligning needs two frames out of the line, distributing three; frames
in the line keep their place and are not counted.

The boxes are read off the page (the node view's axis-aligned wrapper, so a turned frame
counts with its bounding box), turned into cm at the zoom and added to each frame's offsets,
as the arrows do; a side float is clamped into its column and below its paragraph's top, so
it may stop short of the line. One undo step. Limits: a single frame does not align to the
margin or page (Word's "Align to Margin"); frames on different pages are lined up by their
screen positions, which only makes sense on one page.

## On a changed page

A smaller paper or another orientation or margin moves the frames of the text it would push off
the page (`fitFrames.ts`, in the page setup's own undo step, `watchState`'s `along`): one that lay
inside the text of a page that gets shorter that way stays inside the text, one on the page on the
page; one hanging over the edge was put there and keeps its offset. A frame the file aligns to the
page, its text area or a margin (`frameAlign`) stays aligned: its offset is worked out anew
(`realigned`), also where it would have fitted. The document changes, not just
its drawing, so a saved file shows it in every program; going back is an undo, not the old size.
Limits: frames in cells and header/footer zones stay as they are, and so do a deleted section
break's.

## Groups

A group is a `frameGroup` node (`extensions/frameGroup.ts`, JSON helpers in
`utils/frameGroups.ts`): inline, `content: '(image|textBox)+'`, atom, with a picture's
attrs. Those place and wrap the union of its members' boxes (`width`/`height`, px) as a
picture's place it; each member runs through (`wrap: 'through'`) at `wrapOffset`/
`wrapOffsetY` cm from the group's corner, its own placement attrs dropped (`memberJson`).
Nested groups flatten into one level (both word processors keep them; the gain is small).

- **View.** The picture's `ImageView` over a clear picture of the box, with a
  `contentDOM` (`.frame-members`) holding the members' own views over it. `placeInColumn`
  and `pagePlace` leave a member alone, so its run-through margins count from the group's
  corner, a mark's element between it and the group or not (`memberOf`); the group isolates
  its members' stacking. Layout sees one picture: wrap, bands,
  the page anchor and pagination need nothing else. A group is never resized or turned
  (no handles); its members can be, one by one.
- **Picking.** A press on a member picks the group, unless the group or one of its members
  is selected already (`deferToGroup`: the member's handler steps aside and the group's
  view takes the same event); the right-click menu does the same. Dragging, the arrows,
  Align, wrap and order act on the group as on a picture (`setImageWrap` takes a group).
- **Group/Ungroup.** Layout ▸ Arrange ▸ Group (island Layout tools, command search
  `groupObjects-*`, the several-frames context menu): two or more selected frames out of
  the text, none in a group, become one group anchored where the first was (`groupFrames`).
  Never a chart, a group again or a frame in the line or wrapped by the text (`groupRefusal`):
  the entry stays hoverable, disabled, its tooltip saying why (`groupHint`); a chart a file
  brought inside a group stays there.
  Their boxes are read off the page, so each keeps its place whatever it was placed from;
  the group takes the first one's references (page, body, page anchor) and lies where its
  topmost member did; out of it again they take its rank.
  Ungroup (same menu, the group's context menu) puts every member back as a frame of its
  own (`dissolveGroup`): out of the text at the group's offsets plus its own; a group in
  the line or wrapping text leaves a clear picture holding its box, which the members run
  over (in the line counting from it, `wrapFromCarrier`), so the text does not reflow.
  One undo step each (`closeGroup`). No shortcut: Ctrl+G and Ctrl+Shift+G are taken.
- **Import.** `convertDrawGroup` (ODT), `convertGroup` (DOCX `wpg:wgp` and the drawing canvas `wpc:wpc`, `groupLeaves`) and
  `convertVmlGroup` emit one group: the group's anchor or style places the union, the
  members their offsets in it. Anything but a picture or a box (a formula) follows the
  group on its own. A group holding a box inside a box opens as its members
  (`unnestBoxes`), as a box in a box does.
- **Export.** DOCX writes `wpg:wgp` through the box path (`groupDocxDescriptor`,
  `groupXml`): `grpSpPr` with `a:chOff`/`a:chExt` equal to `a:off`/`a:ext`, so a member's
  `a:off` is its EMU offset from the corner, and the members stand by rank, their stacking order there; a box is a `wps:wsp` (with `wps:cNvPr`), a
  picture a `pic:pic` whose media relationship the part mints. ODT has no group transform:
  `replaceGroups` writes the members as run-through frames in the group's space between
  GRP marks, before a clear picture placed as the group; `applyGroups` turns that picture's
  frame into the `draw:g` (its style, anchor and z-index) round the members, drops their own
  outermost anchors and the picture's file. A group in the line keeps its members' styles
  free of a vertical place: one placed against the paragraph hung the whole group below the
  baseline in LibreOffice, where the DOCX group stands on it (probed). Paths without groups (the print page, RTF) take
  the dissolved form (`withoutGroups`); text exports read the members' text.
- **Tests.** `freeform-shape.test.ts` (imports, compared through `withoutGroups` with the
  probed placements; round trips ODT, DOCX and across in three placements),
  `frame-selection.test.ts` (Group/Ungroup, the group's box), `dom/objectsUi.mjs` (dragged, typed in), the kitchen sink (an in-line group, schema).

Limits: resizing a group does not scale its members; a box member of a page-anchored group
is written from its page (`wrapFromPage`), as a box has no page anchor; the assistant
has no group token (ai-coverage `todo`); LibreOffice's reading
of the written `draw:g` and `wpg:wgp` is not yet probed in its own render.

## The group's box

`groupBox.ts` keeps a group's box the union of its members' turned boxes (`turnedBox`), as Word
does: a plugin compares the members' places and sizes before and after each edit made inside a
group (moved, resized, turned, nudged, replaced, pasted, deleted) and, where they differ, moves the
group's offsets and size to the union and counts the members back, in the edit's own undo step. A
drag commits at its end, so it fits once. `ungroup`, both exports and layout see one consistent box.

- **Only a changed member.** A group opened, pasted or moved whole keeps the box it came with,
  larger than its members or not; so does one whose member only changed its look or its text.
- **Text.** A box growing with its text is measured once laid out (the plugin view's `update`),
  a second transaction that both undo backends join to the edit (`appendedTransaction`). A style
  or font changed elsewhere does not fit a group until a member changes next.
- **Placement** (`movedPlace`). Out of the text nothing moves. A float stays in its column and below
  its paragraph's top, one in the line at its place there: growing over that edge moves its members
  together, and the text makes room. A right float and a centred band get an x where their edge moves.
- **Turned or mirrored groups, nested groups** do not exist here: both importers turn and flatten
  the members. ODF states no box, so `convertDrawGroup` takes the turned union too.
- **Cells, headers, right to left** need nothing of their own: offsets count from the left edge there.
- **Recording** marks no fit: attribute steps under `RECORDING`. A member struck through still counts.
- **Shared sessions.** Only the client that made the change fits; another's update, undo and redo do not.

Frames pasted with a member selected join its group half a centimetre beside it (`joinGroup`,
`frameOrder.ts`), wherever they were copied from; a copied group, or a chart in a group without one,
goes in behind the group.

## What a frame's x counts from between columns

In a section of several columns `wrapOffset` counts from the frame's column for a wrapped frame and from the text area for one the text runs through. A file that says otherwise leaves a note in `frameAlign` (`keepColumnX`, `xNote`), which layout resolves for the column the anchor lands in (`drawnColumn`, `pageBreaks.ts`), both exports write back and any move voids. A wrapped frame whose place lies in the other column stands at its own column's nearer edge, since CSS wraps no text of another column round it; the file keeps the place. It is moved down from its anchor by a transform (`moveFrame`, `pageBreaks.ts`), as a margin past the column's foot takes it to the next column; WebKit moves a transformed box along the columns too, so there one leaving its column stands on the editor (`data-off-column`).

## The line past a frame

A paragraph ending in frames out of the line (`left`, `right`, `through`) alone, or in them after a line break, still has its mark's line. ProseMirror's shim opens it in Chromium and WebKit, but not after a group, nor in Firefox; `image.ts` names the block `data-mark-line` and `editor.css` shows its trailing BR there. In columns the mark itself is in the line.

## Bands side by side

A frame above and below the text is a float over the whole column, so CSS clears a second one below the first. `besideBands` (`pageBreaks.ts`) gives it the negative margin that stands it at its own offset where it covers none of the bands it passes; the one that began lower then keeps the lines off from the higher top on (its `shape-outside`), and the page break counts the two as one. It holds for frames placed from the page and for those leading one block with an offset, and the print page takes the margins over. Where the first is pushed down by a frame hanging over from the block before, the second stands level with it. Two that would cover each other, a band passing a side frame, one without an offset (the editor's own) and bands of one block in columns still stand below each other. Each pass sets it again.

An empty line needs no width and would stand beside a band: after one set down by an offset (`data-band-over`) every empty paragraph is given a hair (`editor.css`), so it goes above or below.

A line stands above a band where its whole height ends above the band's own distance from the text (`gapAbove`, `pageBreaks.ts`; probed in LibreOffice at 10, 12 and 16pt, single, fixed and least spacing, exact to 0.05mm); the space below its paragraph does not count. A band dropped or picked in the menu therefore hangs from a paragraph whose lines keep that distance (`landingAt`, `frameDrop.ts`), or it would go to the next page with them.

## Resizing by a handle

`holdEdge` (`frameResize.ts`, pictures and boxes alike) keeps a dragged frame in place: the edge or corner opposite the handle stays where it is on a frame out of the line, turned ones along their own sides, during the drag and after, in one undo step; the offsets move with the size (`middleShift`, which the crop shares). An axis whose own place does that already gets no offset: a float at its column's right edge keeps it while its left handle moves, and a frame its file aligns stays aligned. One centred on an axis stays centred there and grows both ways. In the text the top handle reaches no higher than the page's text area, its cell or its box; a frame its anchor cannot hold that high hangs from the paragraph its top then lies in, as after a drop (`landHeld`, `frameDrop.ts`). Recorded, only that new anchor is a change, a move whose struck original keeps the old size and place. In a session others' edits above carry the held edge along with the frame's text, and a frame their edit draws anew keeps the dragged size. Without pages a frame without an x takes none, and a picture sharing its band keeps its end of it. On a phone the web view draws a frame wider than its text smaller (`frameFit`), its offsets with it, so a drop and a handle divide by that scale.
