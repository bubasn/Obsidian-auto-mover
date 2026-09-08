import type { MatchType } from "./MatchType";
import type { TagPatternMode, TextPatternMode } from "Utils/PatternBuilderUtil";

export type TagMatchMode = "any" | "all";

/** UI-only "simple builder" state for `pattern` (fileName type only - frontmatter always edits its value as plain text/regex). Ignored by matching; MatcherUtil only ever reads `pattern`. Its *absence* on the owning Matcher means the field is being edited as raw regex directly, same as before this existed - see `Matcher.patternBuilder`. */
export interface PatternBuilderState {
	mode: TextPatternMode;
	base: string;
}

/** UI-only "simple builder" state for one entry of `tags`, same idea as `PatternBuilderState`. */
export interface TagBuilderState {
	mode: TagPatternMode;
	base: string;
}

/**
 * The condition half of a rule or exclusion: "does this note qualify". Kept as a
 * plain field bag (rather than one class per match type) so a single object can be
 * switched between match types in the UI without losing the other types' fields -
 * flipping the dropdown back and forth doesn't discard what you typed.
 */
export interface Matcher {
	matchType: MatchType;
	/** Regex/string pattern - used by "fileName" (against the note's file name) and "frontmatter" (against the field's value). */
	pattern: string;
	/** One or more tag regex/string patterns - used by "tag". `tags[0]` is the "primary" pattern for $1/$2 capture-group sourcing. */
	tags: string[];
	/** "any" = at least one of `tags` must match (OR); "all" = every one must (AND). Used by "tag". */
	matchMode: TagMatchMode;
	/** Frontmatter key to read - used by "frontmatter", e.g. "Project" or "type". */
	frontmatterField: string;
	/** UI-only simple-builder state behind `pattern`, when matchType is "fileName". Undefined (loaded from settings saved before this existed) falls back to editing `pattern` as raw regex. */
	patternBuilder?: PatternBuilderState;
	/** UI-only simple-builder state behind each entry of `tags`, index-for-index (sparse - a hole, or a missing/short array, means that tag is edited as raw regex). */
	tagBuilders?: (TagBuilderState | undefined)[];
}

/**
 * The bare model default - `patternBuilder`/`tagBuilders` are deliberately left unset
 * here (raw-regex editing) rather than defaulting to the friendly simple builder,
 * since this same default is also what a reconstructed Rule/ExclusionRule (migration,
 * import, duplication) falls back to for a field it didn't explicitly carry. The
 * friendly simple-builder default is instead set explicitly wherever a brand-new
 * matcher is actually created for the first time (the "Add rule"/"Add exclusion"/"Add
 * sub-rule" buttons, and "+ tag pattern") - see RulesSection.ts, ExclusionsSection.ts,
 * RuleCard.ts, MatcherFields.ts.
 */
export function createMatcher(matchType: MatchType = "fileName"): Matcher {
	return {
		matchType,
		pattern: "",
		tags: [""],
		matchMode: "any",
		frontmatterField: "",
	};
}

/** The friendly simple-builder defaults for a brand-new matcher - see `createMatcher`'s doc comment for why these aren't baked into it directly. */
export function defaultPatternBuilder(): PatternBuilderState {
	return { mode: "exact", base: "" };
}

export function defaultTagBuilder(): TagBuilderState {
	return { mode: "exact", base: "" };
}

/** Whether `matcher` has enough filled in to ever match anything. */
export function isMatcherIncomplete(matcher: Matcher): boolean {
	switch (matcher.matchType) {
		case "fileName":
			return matcher.pattern === "";
		case "tag":
			return !matcher.tags.some((tag) => tag !== "");
		case "frontmatter":
			return matcher.frontmatterField === "" || matcher.pattern === "";
	}
}
