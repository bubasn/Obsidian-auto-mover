import type { MatchType } from "./MatchType";

export type TagMatchMode = "any" | "all";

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
}

export function createMatcher(matchType: MatchType = "fileName"): Matcher {
	return {
		matchType,
		pattern: "",
		tags: [""],
		matchMode: "any",
		frontmatterField: "",
	};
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
