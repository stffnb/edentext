# Restrict Editing

Review ▸ Restrict Editing (both chromes, `RestrictEditingDialog.svelte`) lets a document allow
only one kind of change, as Word's pane of that name and LibreOffice's form protection do:

- **Filling in forms** — only the form controls' values (`contentControl.ts`, legacy fields
  included) change. A press outside a control selects the control at or after it, Tab and
  Shift+Tab step through them, wrapping round (`stepToControl`), out of an open field too, whose
  value they give; a key typed at a selected text or combo box opens its field (`contentControl.ts`).
  A control's properties are held (`openControlProperties`).
- **Comments** — only comment marks are added, answered, resolved or removed.
- **Tracked changes** — the record lock (`docs/architecture/review.md`): recording stays on and
  accepting or rejecting asks for the password.
- **No changes (read only)** — the view is not editable at all.

The password is optional. The protection guards against mistakes, not against anyone: the
file itself stays open, as in both word processors.

## Enforcement

`storage/editRestriction.svelte.ts` holds the mode per document (`edentext-edit-restriction`,
JSON `{mode, key?, word?}`), a reactive singleton like the record lock. The `EditRestriction`
extension (`editor/extensions/editRestriction.ts`, priority 1100, so its Tab runs ahead of every
keymap) refuses in `filterTransaction` every transaction whose steps the mode does not allow
(`restrictionAllows`): forms take an `AttrStep` on a control or a `ReplaceStep` swapping one
control for one control, comments only mark steps of the `comment` mark. Every command and key
goes through it, so no button has to know. Let through: transactions without a document
change, a plugin's appended repair, `addToHistory: false`, a shared session's remote steps,
and `RESTRICTION_BYPASS`, which `loadContent` (`App.svelte`) sets for an opened document.

Read only also gives the view `editable: false`; `App.svelte` dispatches an empty transaction
when the mode changes, which is when the view reads it again. The UI greys what edits by
`editsHeld()` (`collab/reading.svelte.ts`, also true for a reader in a shared session), never
by `isEditable` alone, which comments and forms leave on: `ReadGate`, `RibbonGroup`, the
rulers' margins, panes, cards and the context menu, which keeps copying, with comment controls
(`editsHeld(true)`) left on in comments mode. The page setup and the document's variables are no
transactions, so there the greying is the protection. A key or double-click asks `refusesEdit()`;
it and a refused transaction make the status bar say what is allowed. Header and footer zones do not open. The assistant's tools refuse every call but
`read_paragraphs`, and the comment tools in comments mode (`runTool`, `ai/tools.ts`).

## Password

Setting one keeps two hashes (`lockWith`, `App.svelte`): `key`, the SHA-256 the record lock
also keeps (LibreOffice's form), and `word`, the DOCX attributes Word writes
(`crypto/wordProtection.ts`): the legacy 32-bit key of the first 15 characters (ECMA-376
Part 4's example, "Example" → `0x64CEED7E`, is a test), its bytes reversed as eight hex digits in
UTF-16LE after a 16-byte salt, SHA-512, then 100 000 rounds of hash + little-endian counter
(`w:cryptAlgorithmSid="14"`, `w:cryptSpinCount`, `w:hash`, `w:salt`). Lifting checks `key`
first, else `word` in either spelling (`w:hash`/`w:salt`/`w:cryptAlgorithmSid` or
`w:hashValue`/`w:saltValue`/`w:algorithmName`; SHA-1, -256, -384, -512) — `protectionOpens`,
`crypto/protect.ts`; one with neither lifts without asking. A record lock set here carries the
Word hash too, and one read from a DOCX with a hash now asks for its password.

Limit: a character whose low byte is zero takes its high byte, as the specification says; the
code page conversion it names for other characters is not made, so a non-Latin-1 password
may not match Word's hash. Not probed against a Word-made file.

## Files

**DOCX** `w:documentProtection w:edit="forms|comments|readOnly" w:enforcement="1"` plus `word`;
the importer takes `word` from every attribute but `w:edit`, `w:enforcement` and
`w:formatting`. A file holds one protection: a restriction outranks a record lock, which
outranks one carried unenforced (`docxProtection`). Our `key` does not go into DOCX.

**ODF** has no element for it. `settings.xml` gets LibreOffice's `ProtectForm` (forms) or
`LoadReadonly` (read only) — what LibreOffice itself makes of a DOCX's forms and read-only
protection (probed; it drops comments and the hash) — plus our own items, which LibreOffice
ignores: `EdentextEditRestriction` (the mode), `EdentextEditRestrictionKey` and
`EdentextEditRestrictionWord`. A file without ours reads `ProtectForm` as forms and
`LoadReadonly` as read only, both without a password.
A record lock's DOCX hash goes into `EdentextRecordLockWord` beside `RedlineProtectionKey`, so a
password set here or read from a DOCX still opens it after a trip through ODT.

## Not modelled

Editing exceptions are not: DOCX `w:permStart`/`w:permEnd` ranges, a section's `w:formProt`,
ODF `text:section text:protected` (LibreOffice wraps a protected DOCX form's body in one, named
`TextSection`) and `text:protection-key`. They are read through as plain content, so a range
Word leaves free is locked here too, and saving drops the exception. The restriction is
the document's alone and is not shared in a session.
