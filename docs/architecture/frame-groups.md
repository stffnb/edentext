# Several frames: selecting, aligning, grouping

Covers `src/lib/editor/frameSelection.ts` and the arrangement half of `image.ts`
(`moveFrames`, `arrangeFrames`, `startGroupMove`). Frames themselves are in `frames.md`.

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

## Grouping (designed, not built)

Today a file's group opens as its members (`frames.md`, Groups) and is written back as
separate frames: positions and look survive, the group does not. The plan for a group node:

- **Model.** `frameGroup`, an inline atom-like node beside `image`/`textBox`:
  `group: 'inline'`, `content: '(image|textBox)+'`, attrs as a frame's placement (`wrap`,
  `wrapOffset`/`wrapOffsetY`, `wrapFromPage`/`wrapFromBody`, `anchorPage`, `inFront`,
  `zIndex`, `wrapDist`, `width`/`height` of the union, `rotation`). Its members keep their
  own attrs but their offsets count from the group's corner (`wrap: 'through'` inside it).
  A member is reached by a click inside a selected group (Word's second click), so the node
  view holds the members' own node views in a positioned box.
- **Editing.** Group (Ctrl+Shift+G in LibreOffice, Ctrl+G in Word, both taken here; a ribbon
  and context menu entry is enough) wraps the frames of a `FrameSelection`: the union of
  their page boxes becomes the group's box, each member's offsets are rewritten relative to
  it, and the group sits where the first member was anchored. Ungroup does the reverse, so
  nothing moves on the page. Moving, the arrows, wrap and stacking act on the group;
  resizing it scales the members' offsets and sizes about its corner.
- **Import.** `convertGroup` (DOCX `wpg:wgp`, `groupLeaves`), `convertVmlGroup` and
  `convertDrawGroup` already compute every member's place in the group's space; they would
  emit one `frameGroup` with the members inside instead of stacking them over a
  `SPACER_IMAGE`. Nested groups flatten into one level (both word processors keep them;
  the gain is small).
- **Export.** DOCX writes `wpg:wgp` with `wpg:grpSpPr` (`a:chOff`/`a:chExt` equal to
  `a:off`/`a:ext`, so member coordinates are EMUs from the group's corner) and each member
  as `wps:wsp` or `pic:pic` inside; ODT writes `draw:g` holding the members, each with its
  own `svg:x`/`svg:y` from the anchor (ODF has no group transform). Pictures in a DOCX group
  need their relationships from the group's part, as today's single pictures do.
- **Cost.** Node view, selection inside a group, the layout pass (`placeInColumn`,
  `pageBreaks.ts`) learning a group's box, four import paths and two exports with round-trip
  tests: more than one package.
