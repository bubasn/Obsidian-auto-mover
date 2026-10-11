import { Rule } from "Models/Rule";
import { ExclusionRule } from "Models/ExclusionRule";
import { MATCH_TYPES } from "Models/MatchType";
import loggerUtil from "Utils/LoggerUtil";
import {
	buildTagPattern,
	buildTextPattern,
	legacyBuildTagPattern,
	legacyBuildTextPattern,
	type TextPatternTarget,
} from "Utils/PatternBuilderUtil";

export const CURRENT_SCHEMA_VERSION = 3;

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Accepts either the current `{tags, matchMode, folder}` tag-rule shape or the very
 * old pre-v2 `{regex, folder}` shape (which can still show up under a schemaVersion
 * that claims 2, e.g. from a hand-edited or partially-migrated data.json) and
 * normalizes to `{tags, matchMode}` either way. */
function normalizeOldTagRule(raw: any): { tags: string[]; matchMode: "any" | "all" } {
	if (Array.isArray(raw?.tags)) {
		return { tags: raw.tags, matchMode: raw.matchMode === "all" ? "all" : "any" };
	}
	return { tags: [raw?.regex ?? ""], matchMode: "any" };
}

function oldMovingRuleToSubRule(raw: any): Rule {
	return new Rule({ matchType: "fileName", pattern: raw?.regex ?? "" }, raw?.folder ?? "", [], raw?.matchStrategy, raw?.templatePath);
}

/**
 * Fills in or coerces the fields matching reads, in place, so a hand-edited or partial
 * rule can't break matching. A missing `pattern` used to become `new RegExp(undefined)`,
 * which matches every file in the vault. A missing `tags` or `subRules` threw and
 * aborted the whole sweep. An old `{regex}` exclusion keeps its pattern, and a missing
 * or unknown `matchType` becomes "fileName" (the constructor default). Unknown keys
 * are left alone.
 */
function sanitizeMatcher(raw: any): void {
	if (!MATCH_TYPES.includes(raw.matchType)) raw.matchType = "fileName";
	if (typeof raw.pattern !== "string") raw.pattern = typeof raw.regex === "string" ? raw.regex : "";
	raw.tags = Array.isArray(raw.tags) ? raw.tags.map((t: unknown) => (typeof t === "string" ? t : "")) : [""];
	if (raw.tags.length === 0) raw.tags = [""];
	raw.matchMode = raw.matchMode === "all" ? "all" : "any";
	if (typeof raw.frontmatterField !== "string") raw.frontmatterField = "";
}

/**
 * Simple-builder patterns saved by an older version captured the file extension
 * ("Starts with Scroll " -> "$1" = "42.md"), never matched "Invoice.md" with "Exact
 * match Invoice", missed the contents of an excluded folder, and kept a tag typed
 * without "#". A stored pattern that still equals what the old builder generated from
 * the saved builder state is rebuilt with the current builder. Anything the user has
 * edited by hand no longer equals it, and is left alone.
 */
function rebuildBuilderPatterns(raw: any, target: TextPatternTarget): void {
	const builder = raw.patternBuilder;
	if (raw.matchType === "fileName" && builder && typeof builder.base === "string" && raw.pattern === legacyBuildTextPattern(builder.base, builder.mode)) {
		raw.pattern = buildTextPattern(builder.base, builder.mode, target);
	}
	if (!Array.isArray(raw.tagBuilders)) return;
	raw.tagBuilders.forEach((tagBuilder: any, i: number) => {
		if (tagBuilder && typeof tagBuilder.base === "string" && raw.tags[i] === legacyBuildTagPattern(tagBuilder.base, tagBuilder.mode)) {
			raw.tags[i] = buildTagPattern(tagBuilder.base, tagBuilder.mode);
		}
	});
}

function sanitizeRules(list: unknown): any[] {
	if (!Array.isArray(list)) return [];
	return list
		.filter((raw) => raw != null && typeof raw === "object")
		.map((raw) => {
			sanitizeMatcher(raw);
			rebuildBuilderPatterns(raw, "name");
			if (typeof raw.folder !== "string") raw.folder = "";
			raw.subRules = sanitizeRules(raw.subRules);
			return raw;
		});
}

function sanitizeExclusions(list: unknown): any[] {
	if (!Array.isArray(list)) return [];
	return list
		.filter((raw) => raw != null && typeof raw === "object")
		.map((raw) => {
			sanitizeMatcher(raw);
			rebuildBuilderPatterns(raw, "path");
			return raw;
		});
}

/**
 * Migrates a raw settings object (freshly loaded from disk, or freshly imported from
 * an exported JSON file) forward to the current schema. Safe to call on
 * already-current settings - it's version-gated and each step only touches data
 * that's still in the old shape.
 *
 * v1 -> v2: `tagRules` moves from a flat `{regex, folder}` shape (one tag pattern per
 * rule) to `{tags: string[], matchMode, folder}`, and two new global settings
 * (`fuzzyFolderMatching`, `defaultMatchStrategy`) are introduced.
 *
 * v2 -> v3: `movingRules`, `tagRules`, and `projectRules` - three separate rule lists
 * with three separate settings-UI sections - collapse into one ordered `rules: Rule[]`
 * list. Every `Rule` carries a `Matcher` (matchType "fileName" | "tag" | "frontmatter")
 * instead of the type being baked into which array it lived in, and can have its own
 * sub-rules (of any match type) instead of only project rules being allowed a nested
 * list. Concatenation order preserves the old precedence (project rules were matched
 * first, then moving rules, then tag rules). `exclusionRules` moves from a bare
 * `{regex}` (tested against the file's full path) to the same flat `Matcher` shape,
 * still tested against the path for its "fileName" type.
 */
export function migrateSettings(raw: any): any {
	if (raw == null || typeof raw !== "object") return raw;

	const schemaVersion: number = typeof raw.schemaVersion === "number" ? raw.schemaVersion : 1;

	if (schemaVersion < 2) {
		if (raw.fuzzyFolderMatching == null) raw.fuzzyFolderMatching = true;
		if (raw.defaultMatchStrategy == null) raw.defaultMatchStrategy = "startsWith";
	}

	if (schemaVersion < 3) {
		const oldProjectRules: any[] = Array.isArray(raw.projectRules) ? raw.projectRules : [];
		const oldMovingRules: any[] = Array.isArray(raw.movingRules) ? raw.movingRules : [];
		const oldTagRules: any[] = Array.isArray(raw.tagRules) ? raw.tagRules : [];

		const migratedProjectRules = oldProjectRules.map((p) => {
			const subRules: any[] = Array.isArray(p?.rules) ? p.rules : [];
			return new Rule(
				{ matchType: "frontmatter", frontmatterField: "Project", pattern: `^${escapeRegExp(p?.projectName ?? "")}$` },
				p?.folder ?? "",
				subRules.map(oldMovingRuleToSubRule),
				p?.matchStrategy,
				p?.templatePath,
			);
		});

		const migratedMovingRules = oldMovingRules.map(
			(m) => new Rule({ matchType: "fileName", pattern: m?.regex ?? "" }, m?.folder ?? "", [], m?.matchStrategy, m?.templatePath),
		);

		const migratedTagRules = oldTagRules.map((t) => {
			const { tags, matchMode } = normalizeOldTagRule(t);
			return new Rule({ matchType: "tag", tags, matchMode }, t?.folder ?? "", [], t?.matchStrategy, t?.templatePath);
		});

		raw.rules = [...migratedProjectRules, ...migratedMovingRules, ...migratedTagRules];
		delete raw.projectRules;
		delete raw.movingRules;
		delete raw.tagRules;

		const oldExclusionRules: any[] = Array.isArray(raw.exclusionRules) ? raw.exclusionRules : [];
		raw.exclusionRules = oldExclusionRules.map((e) => new ExclusionRule({ matchType: "fileName", pattern: e?.regex ?? "" }));

		raw.collapseSections = { tutorial: raw.collapseSections?.tutorial ?? false };

		const migratedCount = migratedProjectRules.length + migratedMovingRules.length + migratedTagRules.length;
		if (migratedCount > 0) {
			loggerUtil.info(`Migrated ${migratedCount} rule(s) from the old moving/tag/project format to the unified rule model.`);
		}
	}

	raw.rules = sanitizeRules(raw.rules);
	raw.exclusionRules = sanitizeExclusions(raw.exclusionRules);
	if (raw.collapseSections == null || typeof raw.collapseSections !== "object") delete raw.collapseSections;

	raw.schemaVersion = CURRENT_SCHEMA_VERSION;
	return raw;
}
