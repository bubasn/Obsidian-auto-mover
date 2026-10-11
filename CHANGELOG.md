# Changelog

## Unreleased (pass 2, 2026-10-11)

### Fixed
- Destination folders are cleaned and checked before a move. A `..` segment from a
  captured file name or frontmatter value could move a note out of its rule folder or
  out of the vault. An unfilled `$2` created a folder literally named `$2`, and
  leading/trailing/doubled slashes produced paths like `/Archive//note.md`. These are now
  refused (`invalid_path`) or normalized. (4a9135f)
- Move on save evaluated a note before Obsidian re-indexed it, so a just-added excluded
  tag (e.g. `#archive`) was ignored and the note moved anyway. Markdown notes are now
  evaluated on metadataCache `changed`. (cac7d45)
- A hand-edited or partial `data.json` could break matching. A rule without `pattern`
  matched every file, which moved the whole vault into its folder. A missing
  `tags`/`subRules` aborted the sweep, and an old `{regex}` exclusion never matched.
  Settings are now sanitized on load and import. (1fed37a)
- The simple builder's file-name patterns ignored the extension: "Exact match Invoice"
  never matched `Invoice.md`, and "Starts with Scroll " plus a subfolder routed
  `Scroll 42.md` into `Scrolls/42.md/`. An exclusion built by picking a folder matched
  nothing. A tag typed without `#` never matched. Stored builder patterns are rebuilt
  on load. (829fe94)
- Fuzzy matching treated non-ASCII letters as word boundaries, so `Gr` matched
  `Grönsaker`. (5427060)
- A note named like the new folder it was moved into collided with the folder note
  created from the template, and wasn't moved. This also applies when the names differ only in letter case. (10b92d7, 4fb8a7b)
- Frontmatter fields are matched regardless of key case, as in the original AutoMover's
  `Project`/`project`. (0048836)
- Import now fills in default settings. A second export to the vault (mobile) no longer
  fails. (95fe081)
- Settings UI: the incomplete-rule message never showed, the plugin's `summary` styles
  leaked into every `<details>` in Obsidian, a half-typed timer such as `5:00` was saved
  as 5 hours, and a duplicated exclusion shared state with the original. (2d3a38c)

### Changed
- The settings tab is reorganized with the essentials first: When to move → Rules →
  Exclusions → Test a note → Advanced (collapsed) → How matching works. Labels and help
  text are rewritten. Every field has a linked label, rules and exclusions can be
  reordered with the arrow keys, toggles expose `aria-expanded`/`aria-pressed`, there
  are visible focus rings, and the "Test a note" result and disabled cards are shown
  with text, not only colour. `data.json` is unchanged. (2d3a38c)

### Tests
- 57 → 128 tests. New: path safety, move-on-save trigger, malformed settings, builder
  patterns, unicode folders, folder-note collision, frontmatter matching, settings
  import/export, plugin-level edge cases (collisions, loops, non-markdown files, repeated
  events, notices), and a happy-dom render of the settings tab. The test shim now
  refuses to overwrite on rename/create, like Obsidian, and the sandbox integration test
  only sees its own folder. (0206b0e, 05eb659, a9e9be4)

### Removed
- `automover-fork-prompt.md`: the original feature brief for the fork. It described the
  old three-list rule model and is superseded by this README.

## Bugfix pass 1 (2026-10-11)

### Fixed
- Settings from the original AutoMover (no `schemaVersion`) were not migrated on load,
  so all old rules and exclusions were silently dropped. The defaults were merged in
  before migrating. (e2abd85)
- An OR tag rule that matched through a pattern other than the first left a literal `$1`
  in the destination (and created a folder named `$1`). (f80273b)
- Fuzzy matching only looked at the last path segment. A sub-rule under a captured code
  (e.g. `UU/$1` + `important`) created a bare `1dl042/important` next to
  `1DL042 - Programmering`. Every missing segment is now resolved. A same-name sibling
  in different letter case is preferred over prefix matches instead of being reported
  as ambiguous. (6a3f704)
- Overlapping triggers (open/save/timer) could race inside `moveFile`. This caused
  duplicate folder-note creation and repeated renames. Moves are now queued. (4a38b60)
- Changing a setting (including every keystroke in the timer field) ran a full vault
  sweep immediately. It now only re-arms or stops the timer. (9fe2e17)
- Markdown notes not yet indexed by the metadata cache (startup, just created) were
  routed with empty tags/frontmatter, which bypassed tag/frontmatter exclusions. They
  are now skipped until indexed. (f8dca95)
- Move notices named the requested folder instead of the folder the note actually
  landed in after a fuzzy match. (f1e4255)

### Changed (from the WIP snapshot af22c71, reviewed)
- Moves use `fileManager.renameFile`, so links are updated.
- A `createFolder` race is tolerated.
- Vault sweeps move files one by one.
- The timer is stopped on unload or when disabled.

## 1.1.0
- Unified rule model (v3 schema): file-name / tag / frontmatter rules with nested
  sub-rules. Simple pattern builders, "Try it" preview, per-rule options (match
  strategy, create folders, folder-note template), exclusions as matchers.
- Fuzzy folder matching, AND/OR multi-tag rules, Templater folder notes.
