# Backing up and restoring

Settings ▸ Storage and the command search offer **Back up…** and **Restore…** (`BackupDialog.svelte`,
opened by `OPEN_BACKUP_EVENT`). One file takes the settings, the AutoText library and the reader's own
templates with their folders to any browser or the desktop app.

| File | What |
|---|---|
| `storage/backupKeys.ts` | Every storage key with its class; only `setting` keys can be in a file |
| `storage/backupSettings.ts` | One reader per setting: what of a value may leave and come in |
| `storage/backupFile.ts` | The zip: `makeBackup`, `openBackup`, `restoreBackup` |
| `storage/prefs.ts` | `asIfStored`, `restorePrefs`, `onRestored` |

## The file

`EdenText-backup-YYYY-MM-DD.zip`:

| Entry | Content |
|---|---|
| `edentext-backup.json` | `{format: "edentext-backup", version: 1, created, app, settings, templates, templateFolders}`. `settings` maps a storage key to its stored string; `templates` lists `{file, name, folder, preview?}` |
| `autotext.json` | Exactly what Manage AutoText ▸ Export writes, and its Import reads |
| `templates/1.ott`, … | Each template as the document it is |
| `previews/1`, … | Its picture, where it has one |

A zip and not one JSON file: templates may take 500 MB, base64 adds a third, and one string of that
length is more than a browser can hold. The documents and `autotext.json` also stay usable by hand.
It is not encrypted, and the dialog says so.

- A higher `version`, here or in `autotext.json`, is refused as a newer version's file. Unknown
  settings are ignored, so a new setting needs no new version.
- Writing streams into a `Blob`, one template in memory at a time; a template that cannot be read
  fails the whole backup. The save picker opens first, within the click; without one it is a download.

## What goes in

`backupKeys.ts` gives each key one class: `setting`, `library`, `service` (addresses, keys, every
switch by which text or speech leaves the computer), `local` (what this browser keeps or runs),
`trace`, `document`. The unit test looks for key names in the source and fails for one not listed.

- **AI:** only the user's own commands. **Word completion:** the options, not the collected words.
- **LanguageTool, dictation:** nothing, not even the switch, which would start sending.
- **Keep documents:** left out, since a file could make a browser store or drop documents.
- **Collaboration:** what the lists show; no room, link or password is a setting.

## Restoring

The file is untrusted. `openBackup` changes nothing: it bounds each part by the bytes it unpacks to,
compares its checksum, and counts what the dialog shows.

- **Settings.** `asIfStored` lets the key's own loader read the file's value as if it were stored;
  what is written is what the loader made of it, never the raw value. A setting the file does not
  hold stays. All are stored or none (`restorePrefs`).
- **Lists the user typed in are joined**, not replaced: dictionary, AutoCorrect entries (the file wins
  for the same word), exceptions, sources, AI commands. A **user name** only fills an empty one.
- **AutoText** goes through the import of an AutoText file (`readAutoTextSteps`), stored by the
  hundred. **Templates** are checked by `isDocument` and stored one by one. The same content under
  the same name is skipped, a taken name gets a number, nothing is deleted.
- Limits and a full storage stop with what did not fit, by name. Since every step is stored whole and
  a second run skips what is there, an interrupted restore is finished by restoring again.

## Taking effect

A store that holds its value in memory registers `onRestored(key, reread)`. `restorePrefs` calls
these and tells the other tabs over a `BroadcastChannel`, so none writes an old value back; as Firefox may
deliver the word before the value, a tab reads again at the storage event. No reload
is needed, and the document is not touched. The libraries tell other tabs themselves.

## Where it is not offered

- **Embedded:** the host sets the preferences, so neither the search nor Settings offers it; Manage
  AutoText still exports.
- **Storage blocked:** the row says it is not available.
- **Documents kept: none**, or templates switched off by the installation: templates are backed up if
  there are any, but not restored; the dialog says so. Settings and AutoText work.
