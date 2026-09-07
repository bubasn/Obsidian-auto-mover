import { TagRule } from "Models/TagRule";
import loggerUtil from "Utils/LoggerUtil";

export const CURRENT_SCHEMA_VERSION = 2;

/**
 * Migrates a raw settings object (freshly loaded from disk, or freshly imported
 * from an exported JSON file) forward to the current schema. Safe to call on
 * already-current settings - it's version-gated and each step only touches data
 * that's still in the old shape.
 *
 * v1 -> v2: `tagRules` moves from a flat `{regex, folder}` shape (one tag pattern
 * per rule) to `TagRule` (`{tags: string[], matchMode, folder}`), and two new global
 * settings (`fuzzyFolderMatching`, `defaultMatchStrategy`) are introduced.
 *
 * The tag-rule shape check runs unconditionally, regardless of the stated
 * `schemaVersion` - a data.json can end up with old-shape `{regex, folder}` tag
 * rules under a `schemaVersion: 2` tag (e.g. hand-edited, partially imported, or
 * merged in from another device), and version-gating the coercion would silently
 * leave those rules dead: `RuleMatcherUtil` reads `rule.tags`, finds it missing,
 * logs "no tag patterns", and skips the rule entirely.
 */
export function migrateSettings(raw: any): any {
	if (raw == null || typeof raw !== "object") return raw;

	const schemaVersion: number = typeof raw.schemaVersion === "number" ? raw.schemaVersion : 1;

	const oldTagRules: any[] = Array.isArray(raw.tagRules) ? raw.tagRules : [];
	const migratedCount = oldTagRules.filter((rule) => !Array.isArray(rule?.tags)).length;
	raw.tagRules = oldTagRules.map((rule) => {
		if (Array.isArray(rule?.tags)) return rule; // already migrated, leave as-is
		return new TagRule([rule?.regex ?? ""], "any", rule?.folder ?? "");
	});

	if (migratedCount > 0) {
		loggerUtil.info(`Migrated ${migratedCount} tag rule(s) from the old single-tag format to schema v2.`);
	}

	if (schemaVersion < 2) {
		if (raw.fuzzyFolderMatching == null) raw.fuzzyFolderMatching = true;
		if (raw.defaultMatchStrategy == null) raw.defaultMatchStrategy = "startsWith";
	}

	raw.schemaVersion = CURRENT_SCHEMA_VERSION;
	return raw;
}
