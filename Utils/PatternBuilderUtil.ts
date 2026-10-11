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

/**
 * What a fileName pattern is tested against: a rule sees the file name ("Scroll 42.md"),
 * an exclusion sees the full vault path ("Archive/Scroll 42.md").
 */
export type TextPatternTarget = "name" | "path";

/** An optional trailing ".ext", so "Invoice" matches "Invoice.md" and a capture never swallows the extension. */
const OPTIONAL_EXTENSION = "(?:\\.[^./]+)?";

/**
 * Builds the fileName pattern for a simple-mode base value + strategy. The base is what
 * the user sees as the note's name, so the extension is optional and kept out of $1:
 * "Starts with Scroll " on "Scroll 42.md" captures "42", not "42.md". For an exclusion
 * path, "Exact match" on a folder also covers everything inside it. An empty base
 * builds "" so the card reads as incomplete instead of matching nothing silently.
 */
export function buildTextPattern(base: string, mode: TextPatternMode, target: TextPatternTarget = "name"): string {
	const cleaned = target === "path" ? base.replace(/\/+$/, "") : base;
	if (cleaned === "") return "";
	const esc = escapeRegexLiteral(cleaned);
	switch (mode) {
		case "exact":
			return target === "path" ? `^${esc}(?:/.*|\\.[^./]+)?$` : `^${esc}${OPTIONAL_EXTENSION}$`;
		case "startsWith":
			return target === "path" ? `^${esc}(.*)$` : `^${esc}(.*?)${OPTIONAL_EXTENSION}$`;
		case "endsWith":
			return `^(.*?)${esc}${OPTIONAL_EXTENSION}$`;
		case "contains":
			// Only characters before a trailing ".ext" are searched, so "md" doesn't match every note.
			return `^(?:(?!\\.[^./]+$).)*?${esc}`;
	}
}

/**
 * Builds a tag pattern for a simple-mode base tag + strategy. "subtags" is descendants
 * only - it deliberately excludes `base` itself, so the exact tag and its subtags can
 * route to different rules. A base typed without "#" gets one, since every tag a note
 * carries starts with "#".
 */
export function buildTagPattern(base: string, mode: TagPatternMode): string {
	const trimmed = base.trim();
	if (trimmed === "") return "";
	const esc = escapeRegexLiteral(trimmed.startsWith("#") ? trimmed : `#${trimmed}`);
	return mode === "subtags" ? `^${esc}/(.+)$` : `^${esc}$`;
}

/** What `buildTextPattern`/`buildTagPattern` generated before pass 2 - only used by Settings/Migrations.ts to recognise (and rebuild) a stored pattern the builder wrote. */
export function legacyBuildTextPattern(base: string, mode: TextPatternMode): string {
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

export function legacyBuildTagPattern(base: string, mode: TagPatternMode): string {
	const esc = escapeRegexLiteral(base);
	return mode === "subtags" ? `^${esc}/(.+)$` : `^${esc}$`;
}
