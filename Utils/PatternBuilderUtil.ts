/**
 * Turns the "simple builder" fields (a plain base value + a Exact/Starts with/...
 * dropdown) into the actual regex stored on a Matcher, so Utils/MatcherUtil never has
 * to know the simple builder exists - it only ever sees the resulting pattern/tag
 * string, exactly as if the user had hand-written the regex.
 */

/**
 * The simple-builder mode for a fileName/frontmatter pattern or a tag pattern.
 * There's deliberately no "raw"/regex member here - a field being edited as raw regex
 * is represented by the *absence* of builder state (`patternBuilder`/`tagBuilders[i]`
 * undefined) rather than by a mode value, since raw regex has no base+strategy to
 * remember in the first place. See Models/Matcher.ts.
 */
export type TextPatternMode = "exact" | "startsWith" | "endsWith" | "contains";
export type TagPatternMode = "exact" | "subtags";

export const TEXT_PATTERN_MODES: TextPatternMode[] = ["exact", "startsWith", "endsWith", "contains"];
export const TEXT_PATTERN_MODE_LABELS: Record<TextPatternMode, string> = {
	exact: "Exact match",
	startsWith: "Starts with",
	endsWith: "Ends with",
	contains: "Contains",
};

export const TAG_PATTERN_MODES: TagPatternMode[] = ["exact", "subtags"];
export const TAG_PATTERN_MODE_LABELS: Record<TagPatternMode, string> = {
	exact: "Exact tag",
	subtags: "This tag's subtags",
};

/** Escapes `value` so, embedded in a regex, it matches only itself. */
export function escapeRegexLiteral(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Best-effort "did the user just type actual regex syntax" check, used to
 * auto-switch a simple-builder field into raw regex mode. Deliberately only fires on
 * strong, unambiguous signals - a backslash escape (\d, \w, \.), a character class
 * ([...]), alternation (|), or a quantifier right after a group/dot (.+, .*, ){2,}) -
 * because a bare "(" or "." alone is common in ordinary file names and tags (e.g.
 * "Draft (v2).md"), and would otherwise be wrongly treated as regex.
 */
const STRONG_REGEX_SIGNALS = /\\.|\[[^\]]*\]|\||\.[*+?]|\)[*+?{]/;

export function looksLikeRegex(value: string): boolean {
	return STRONG_REGEX_SIGNALS.test(value);
}

/** Builds the fileName/frontmatter pattern for a simple-mode base value + strategy. */
export function buildTextPattern(base: string, mode: TextPatternMode): string {
	const esc = escapeRegexLiteral(base);
	switch (mode) {
		case "exact":
			return `^${esc}$`;
		case "startsWith":
			return `^${esc}(.*)$`;
		case "endsWith":
			return `^(.*)${esc}$`;
		case "contains":
			return esc;
	}
}

/** Builds a tag pattern for a simple-mode base tag + strategy. "subtags" is descendants only - it deliberately excludes `base` itself, so the exact tag and its subtags can route to different rules. */
export function buildTagPattern(base: string, mode: TagPatternMode): string {
	const esc = escapeRegexLiteral(base);
	return mode === "subtags" ? `^${esc}/(.+)$` : `^${esc}$`;
}
