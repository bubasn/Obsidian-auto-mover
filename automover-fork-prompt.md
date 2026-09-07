# Extend AutoMover (Obsidian plugin) — fuzzy folder matching + AND/OR tag rules

I'm forking the AutoMover Obsidian plugin (by al0cam) for personal use. I've attached the
full plugin source. I want two features added on top of the existing behavior, without
breaking anything that currently works.

## Context

AutoMover moves notes into folders based on rules (moving rules by filename, tag rules,
project rules). Rules can use regex with capture groups to build dynamic destination paths
(e.g. `#areas/course/(.+)` → `Areas/Courses/$1`). The plugin currently resolves the
computed destination path literally and creates it if it doesn't exist.

My vault's real folders are named `{code} - {full name}` (e.g. `1DL042 - Programmering`),
but my tags only encode the code (`1DL042`). A regex capture only ever gives me the code,
so today a dynamic rule creates a *new* bare-code folder next to the existing named one
instead of routing into it. I need the plugin to find the existing folder instead of
blindly creating a new one.

Separately, my tag rules are currently one-tag-per-rule. I want the option to require
multiple tags on a single rule (AND) or match any of several (OR), similar to what the
`obsidian-auto-note-mover-improved` fork already does — feel free to reference that
plugin's approach if it's cleaner than building from scratch, but this needs to work on
top of AutoMover's existing rule engine (moving rules, tag rules, project rules), not
replace it.

## Feature 1: Fuzzy folder matching (priority — this is the main fix I need)

When a rule resolves a destination path (after regex/capture-group substitution):

1. Check if the exact destination path already exists. If yes, use it (current behavior).
2. If not, look inside the **parent folder** of the computed destination for an existing
   subfolder whose name **starts with** the final path segment (the captured value), e.g.
   computed path ends in `.../1DL042` and an existing sibling folder is
   `.../1DL042 - Programmering` — match on that and route the note there instead of
   creating a new folder.
3. If no matching sibling folder is found, fall back to current behavior: create the
   literal computed path.
4. This matching should apply consistently across moving rules, tag rules, and project
   rules — one shared resolution function, not duplicated per rule type.
5. Matching should be case-insensitive and tolerant of the separator between code and name
   (space, `-`, `–`, `_` etc.) — don't hardcode `" - "` as the only separator.
6. Add a settings toggle to turn fuzzy matching on/off globally, defaulting to on. If off,
   restore the current exact-path/create-if-missing behavior exactly as it is today.
7. If `debugLogging` is enabled, log whether a rule matched exactly, matched fuzzily, or
   fell through to creation, and which folder it chose.

## Feature 2: AND/OR multi-tag rules

Extend tag rules (and ideally project sub-rules, if it fits naturally) so a single rule
can require multiple tags:

1. Each rule can hold one or more tag patterns instead of exactly one.
2. A `matchMode` field per rule: `"any"` (OR — matches if the note has at least one of the
   listed tags) or `"all"` (AND — matches only if the note has every listed tag).
3. **Backward compatibility is required**: existing exported settings with the current
   single-`regex`-field shape must still load and behave identically (treat a single
   pattern with no `matchMode` as `"any"` with one entry). Write a migration step if the
   internal schema changes, don't just hope old JSON happens to parse.
4. Update the settings UI to let me add/remove multiple tag patterns per rule and pick the
   match mode, consistent with the existing UI style (collapsible sections, etc.) already
   in the plugin.
5. Rule evaluation order stays first-match-wins, top to bottom, same as today.

## Constraints / things not to change

- Don't touch `movingRules`' filename-regex behavior beyond wiring it into the shared
  fuzzy-folder-resolution function from Feature 1.
- Don't change exclusion rule behavior.
- Keep Import/Export working — exported settings should remain a single JSON file I can
  back up and re-import, migrated forward if the schema changed.
- I'll be testing this against a copy of my real vault before trusting it — flag anywhere
  the new folder-resolution logic could plausibly move a note somewhere destructive (e.g.
  multiple sibling folders matching the fuzzy prefix), and prefer failing safe (skip the
  move, log a warning) over guessing when a match is ambiguous.

## Deliverable

Modify the attached plugin source directly. Point out any existing tests and extend them
to cover: exact match, fuzzy match, no match (create new), ambiguous fuzzy match (multiple
candidates), AND-mode multi-tag, OR-mode multi-tag, and old-format settings migration.
