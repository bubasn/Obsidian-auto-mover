# AutoMover Enhanced

Personal fork of [al0cam/AutoMover](https://github.com/al0cam/AutoMover) (plugin id `auto-mover`).
It moves notes and other files into folders by ordered rules on the file name, tags or a
frontmatter field. On top of the original it adds fuzzy folder matching, AND/OR
multi-tag rules, nested sub-rules, a simple pattern builder, a live "Test a note"
preview, a live "where will this note go" card in the editor, and folder-note templates.

## How a file is routed

1. **Exclusions** are checked first. A file that matches any enabled exclusion is never moved.
2. **Rules** are tried top to bottom. The **first** enabled rule that matches and has a folder wins.
3. That rule's **sub-rules** are tried the same way. A matching sub-rule moves the note into
   a folder *inside* the parent's folder. If no sub-rule matches, the note goes to the parent's folder.
4. `$1`, `$2`, ... in the folder are filled in, and the path is cleaned up (see below).
5. The folder is **resolved**: an existing folder is used as is. Otherwise fuzzy matching
   looks for a similar existing folder. Otherwise the folder is created, or the move is
   skipped when "Create missing folders" is off.
6. The file is moved with `fileManager.renameFile`, so links to it are updated. A file is
   never overwritten: a name already taken at the destination, also in different letter
   case (`Note.md` vs `note.md`), is a duplicate and the move is skipped. If the move
   itself fails, the folders and folder note it just created are removed again.

## Rule syntax

### Match on

| Type | Tested against | Example |
| --- | --- | --- |
| File name | The file name **with** extension (`Scroll 42.md`, `scan.pdf`) | `^Invoice` |
| Tag | Each of the note's tags, with `#` (frontmatter and inline, nested tags as `#a/b`). Letter case is ignored, like Obsidian's tags: `^#important$` matches `#Important` | `^#course/(.+)$` |
| Frontmatter field | The field's value (each entry of a list). The key's letter case is ignored, so `Project` also reads `project:`. Object values (nested YAML) are skipped | `Project` = `^Website Redesign$` |

In an **exclusion**, *File name* is tested against the full vault path
(`Archive/2026/Old.md`), so it can exclude a whole folder.

A tag rule can list several tag patterns. **Any tag (OR)** needs one of them to match,
**All tags (AND)** needs every one.

### Simple builder

New rules start in the simple builder, which writes the regex for you:

| Mode | File name rule | Exclusion path | Tag |
| --- | --- | --- | --- |
| Exact match / This file or folder / Exact tag | `Invoice` matches `Invoice.md`, `Invoice.pdf` | `Archive` matches `Archive.md` and everything in `Archive/` | `#meeting` (the `#` is added if missing) |
| Starts with | `Scroll ` on `Scroll 42.md` gives `$1` = `42` | `Archive` matches `Archive…` | – |
| Ends with | `-draft` on `Essay-draft.md` gives `$1` = `Essay` | | – |
| Contains | anywhere in the name, not in the extension (`md` doesn't match every note) | anywhere in the path, not in the extension | – |
| This tag's subtags | – | – | `#course` on `#course/uu/1dl042` gives `$1` = `uu/1dl042` (not `#course` itself) |

The extension is optional and never part of `$1`. Type real regex syntax (`\d`, `[...]`,
`|`, `.+`) or press **Type regex instead** to write the pattern yourself. Raw patterns
are plain JavaScript regexes, tested unanchored. File-name and frontmatter patterns
are case-sensitive, tag patterns are not. An invalid regex is flagged in the field,
never matches, and is logged to the console once.

### Destination folder

- Plain path: `Finance/Invoices`.
- **Route into a subfolder named after the match** adds `/$1`: tag `#course/1dl042`
  with base `Courses` goes to `Courses/1dl042`.
- Raw: `Scrolls/$1`, `Projects/$2/$1`. `$n` is capture group *n* of the rule's own
  pattern. A pattern without groups (e.g. *Exact tag*) puts the whole match in `$1`,
  without the `#`.
- Sub-rule folders are relative to the parent's folder. `./` means the parent's folder itself.
- Cleaned before use: leading, trailing and doubled `/`, `.` segments and spaces around
  segments are dropped.
- **Refused** (the note is not moved, `invalid_path`): a `..` segment, an unfilled `$n`
  (the pattern has no such group), or an empty path.

### Examples

| Goal | Rule |
| --- | --- |
| Invoices to Finance | File name, Starts with `Invoice` → `Finance` |
| Weekly scrolls by number | File name, raw `^Scroll (\d+)` → `Scrolls/$1` |
| Course notes into existing `Courses/1DL042 - Programmering` | Tag, This tag's subtags `#course` → `Courses` + subfolder (fuzzy matching on) |
| Course notes tagged `#important` into a subfolder | Sub-rule of the above: Tag, Exact tag `#important` → `$1` + subfolder → `Courses/1DL042 - Programmering/important` |
| Urgent work only | Tag, `#urgent` AND `#work` → `Priority` |
| Project notes, meetings separate | Frontmatter `Project` = `^Website Redesign$` → `Projects/Website Redesign`, sub-rule Tag `#meeting` → `Meetings` |
| Never touch templates | Exclusion, File or folder path, This file or folder `Templates` |

## Fuzzy folder matching

When the computed folder doesn't exist, each missing path segment is compared with
the existing sibling folders under the already-resolved parent:

- **Strategies:** `Starts with` (default), `Exact name`, `Ends with`, `Contains`. The
  global default is in Advanced, and each rule can override it under **More options**
  (sub-rules inherit the parent's override).
- Letter case is ignored, and so is Unicode composition: macOS stores `ä` as `a` plus a
  combining mark (NFD), and it still matches a typed or tagged `ä` (NFC).
- A match needs a word boundary: any character that isn't a letter or
  digit in any script. So `1DL042` matches `1DL042 - Programmering` but not `1DL0421`, and
  `Gr` doesn't match `Grönsaker`.
- **Several matches → the move is skipped** (fail-safe) and a warning is logged. If
  exactly one of them has the same name in different letter case, that one is used.
  A note that already sits in (or under) exactly one of them stays there, without a warning.
- No match → that segment and everything below it are created (or skipped, see
  *Create missing folders*).

## Folder-note templates

A rule's **More options → Folder-note template** creates a note named after the folder
(`Courses/1dl777/1dl777.md`) when *that rule creates a new folder*. Only the deepest
new folder gets one. Templater's API is used when Templater is installed, so `<% %>` commands
run. If Templater reports an error and creates nothing, the move still happens and no
folder note is logged as created. Without Templater the template text is copied as is,
and a notice says so once per session. A note that is itself named like the
new folder becomes the folder note, and no template copy is made.

## Destination preview

Turn on **Show where a note will go** (Settings → AutoMover Enhanced → When to move) to
get a small card in the bottom-right corner of the open note. As soon as a tag, property
or file name makes a rule match, it shows which folder the note will go to:

```
 ✓ Will move to                                   ×
 📁 Courses › 1DL042 - Programmering › important NEW
 The folders marked "new" don't exist yet and will be created.
 Rule 2 "Courses" › "Important" · Moves when the note is saved.
```

| Colour | Headline | When |
| --- | --- | --- |
| Green | Will move to | The folder exists (also after a fuzzy match, e.g. `#course/1dl042` → `1DL042 - Programmering`). |
| Orange | Will move to | Some folders don't exist yet and will be created. They are dashed and labelled **new**. A rule's folder-note template is named too. |
| Red | Won't move | The move would be skipped: the folder is missing and creating folders is off (labelled **missing**), several folders match (their names are listed), a file with the same name is already there, or the folder can't be used (`..`, an unfilled `$2`). |
| Grey | Won't move | A rule matches, but an exclusion keeps the note in place. |
| Green | Already in its folder | Shown after the note was moved there. A note that is already filed correctly gets no card when you open it. |

The bottom line names the rule (and sub-rules) that matched and which trigger will move
the note. Every state is spelled out in words, so the colours are only a second cue. A
deep path is shortened to its first folder, `…` and the last folders (hover for the full
path); folders that will be created are never hidden.

- The card reads the note's text in the editor, so it updates as you type (after a
  short pause), not only after Obsidian saves the note. Tags in code blocks, inline code
  and comments are ignored. While frontmatter is half-typed and can't be parsed, the
  last saved properties are used.
- It runs the same checks as a real move: exclusions, rule order, sub-rules, `$1`
  substitution, fuzzy matching (a note already inside one of several candidates stays),
  create-missing-folders (global and per rule) and the duplicate-name check.
- It never moves anything itself. **×** hides it until the destination changes. It's
  hidden while no rule matches, and off by default.

## Triggers

| Trigger | When |
| --- | --- |
| Move on open | A file is opened. |
| Move on save | A markdown note is re-indexed after a change (metadataCache `changed`, so the *new* tags and frontmatter are used; this also covers notes created by sync or templates). Other files: on vault `modify`. |
| Rename | A file is renamed or moved by you, while Move on open or Move on save is on. The plugin's own moves are renames too; they are ignored, so a move never triggers another one. |
| Move on a timer | A sweep when the plugin loads, then every hh:mm:ss. Turning it on or changing the interval only re-arms the timer, so the first run is one interval later. |
| Move files | Command palette, ribbon icon, or the settings button. Sweeps every file once. |

Not a trigger: creating a folder.

Markdown notes the metadata cache hasn't indexed yet are skipped until it has. Moves
run one at a time (one queue for all triggers). Notices: a successful move always shows
one ("Moved 3 files: 2 to "Finance", 1 to "Meetings""). With **Show a notice when a
note isn't moved** on, skips are also shown (duplicate name, ambiguous folder, missing
folder, failed). They are always logged to the console.

## Settings layout

1. **When to move**: Move on open (on), Move on save (off), Move on a timer (off), Show
   where a note will go (off, see [Destination preview](#destination-preview)), Move all files now.
2. **Test a note**: enter a sample name/path, tags or frontmatter. The matching exclusion or
   rule (and sub-rule) is marked with a badge, the destination is shown, and rules further
   down that would also match but never run are flagged. It sits above the lists so it
   stays in reach however long the rule list gets.
3. **Rules**: cards with match type, condition, folder, sub-rules, and per-rule **More
   options** (strategy, create folders, template). Each card has a name, an on/off toggle,
   duplicate, delete (click twice, then Undo), collapse (shows a one-line summary), and a
   drag handle (or focus it and press Up/Down).
4. **Exclusions**: the same cards, with one condition each.
5. **Advanced** (collapsed): Fuzzy folder matching (on) and Default match strategy (Starts
   with), Create missing folders (on), Templates folder, Show a notice when a note isn't
   moved (off), Debug logging (off), Export/Import.
6. **How matching works** (collapsible help).

All controls have labels and are keyboard-operable. Styles use Obsidian's theme
variables, so the tab works in light and dark themes.

## Settings file

`data.json` keeps the schema-v3 format (`rules`, `exclusionRules`, `moveOnOpen`, ...).
On load and on import it is migrated and cleaned:

- Original AutoMover data (`movingRules`, `tagRules`, `projectRules`, no
  `schemaVersion`) is converted. Project rules become frontmatter `Project` rules with their
  sub-rules, and the old precedence (project, then name, then tag) is kept.
- Malformed entries are repaired instead of breaking matching. A rule without a pattern
  matches nothing (it used to match every file), a missing `tags`/`subRules` no longer
  aborts the sweep, and an old `{regex}` exclusion keeps its pattern.
- Simple-builder patterns saved by older versions are rebuilt if unchanged since.
  Hand-edited patterns are left alone.

If `data.json` exists but isn't valid JSON, the plugin starts with the default settings
(no rules, so nothing moves), shows a notice and a warning at the top of its settings tab,
and **doesn't save** until you fix or delete the file and reload the plugin. An Import
replaces it and turns saving back on.

**Export/Import** (Advanced) writes or reads one JSON file. Without a file picker (mobile)
it uses `AutoMover_settings.json` in the vault root, and a new export overwrites it.

## Development

```bash
npm install
npm run dev     # esbuild watch
npm run build   # tsc type-check + production bundle -> main.js (committed)
npm test        # vitest run
```

Tests (`test/`) run the real plugin code against real files in temp folders. The
Obsidian API is stubbed by `test/obsidian-shim.ts`, whose rename/create refuse to
overwrite, like Obsidian. `test/SettingsTab.test.ts` renders the settings tab under
happy-dom and checks labels, order, keyboard reorder and two computed styles.

`test/integration.sandbox.test.ts` runs the whole plugin with a realistic rule set in a
temp vault that is deleted afterwards. It no longer touches the dev vault.
Manual test cases are indexed in `Plugin Tests/AutoMover Enhanced/README.md` in the vault.
