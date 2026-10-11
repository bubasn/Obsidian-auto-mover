# Changelog

## Unreleased (bugfix pass, 2026-10-11)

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
