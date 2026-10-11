# AutoMover Enhanced

Personal fork of [al0cam/AutoMover](https://github.com/al0cam/AutoMover) (plugin id `auto-mover`).
It moves notes into folders based on ordered rules. On top of the original it adds
fuzzy folder matching, AND/OR multi-tag rules, nested sub-rules, and folder-note
templates.

## Features

- **Ordered rules, first match wins.** Rules are tried top to bottom. A rule can have
  sub-rules (any match type, any depth). They are tried only after the parent matched,
  and they route into a folder *inside* the parent's destination. A sub-rule folder of
  `./` means "the parent's folder itself".
- **Rule types (match on):**
  - *File name*: regex against the note's file name (e.g. `^Invoice`).
  - *Tag*: one or more tag regexes with match mode **Any (OR)** or **All (AND)**.
  - *Frontmatter field*: regex against a frontmatter value (e.g. `Project` = `^Website Redesign$`).
  - A simple builder (Exact / Starts with / Ends with / Contains / "this tag's subtags")
    writes the regex for you. Type real regex syntax to switch to raw regex.
- **Capture groups.** `$1`, `$2`, ... in the destination folder are filled from the regex
  that matched. For an OR tag rule, that is whichever pattern actually matched (the first
  pattern is preferred).
- **Fuzzy folder matching** (global toggle, default on). If the computed destination
  doesn't exist, each missing path segment is matched against existing sibling folders
  using the match strategy (`startsWith` by default, also `exact`, `endsWith`, `contains`).
  Matching is case-insensitive and needs a word boundary. So `Courses/1dl042` routes into
  `Courses/1DL042 - Programmering`, and `Courses/1dl042/important` into
  `Courses/1DL042 - Programmering/important`.
  - If several siblings match, the move is **skipped** (fail-safe) and a warning is
    logged. The exception is when exactly one sibling has the same name in different
    letter case: that one is chosen.
  - If nothing matches, the literal path is created, unless "create missing folders" is
    off. Then the move is skipped.
- **Exclusions.** A flat list of conditions checked before any rule. A file-name
  exclusion matches against the full vault path, so you can exclude a whole folder.
- **Folder-note templates.** A rule can name a template. When that rule *creates* a new
  folder, a note named after the folder is created inside it. The plugin uses Templater's
  API when Templater is installed, and otherwise copies the template text as-is.
- **Triggers:** move on file open, move on save (modify), a repeating timer, the
  "Move files" command, and a ribbon icon.
- **Safety:**
  - Moves run one at a time.
  - A file is never overwritten (if the destination name exists, it is skipped as a duplicate).
  - Notes the metadata cache hasn't indexed yet are skipped until it has.
  - Links are updated through `fileManager.renameFile`.
- **"Try it" preview** in settings shows which rule and sub-rule would match a sample
  name, tags or frontmatter, and where the note would go.
- **Import/Export** settings as one JSON file. Old AutoMover settings (`movingRules`,
  `tagRules`, `projectRules`, unversioned) are migrated to the current schema (v3) on
  load and on import.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| Move on open / Move on save | on / off | Run the rules for one note when it's opened or modified. |
| Move on a timer (hh:mm:ss) | off | Sweep the whole vault on an interval. Changing the setting only re-arms the timer. |
| Fuzzy folder matching | on | Off = exact path, or create it if missing. |
| Default match strategy | Starts with | Used when a rule doesn't set its own. |
| Create missing folders | on | Off = skip the move instead of creating folders. Can be overridden per rule (⚙). |
| Templates folder | (vault) | Limits the template picker. |
| Notify on skip | off | Also show a Notice for duplicate, ambiguous or failed moves (they are always logged). |
| Debug logging | off | Logs each resolution (exact/fuzzy/created/ambiguous) to the console. |

## Development

```bash
npm install
npm run dev     # esbuild watch
npm run build   # tsc type-check + production bundle -> main.js
npm test        # vitest run (test/), Obsidian API stubbed by test/obsidian-shim.ts
```

Note: `test/integration.sandbox.test.ts` deletes and rebuilds the
`AutoMover Test Sandbox/` folder in the real vault every run. Manual test cases are
indexed in `Plugin Tests/AutoMover Enhanced/README.md` in the vault.
