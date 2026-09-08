import type { ExclusionRule } from "Models/ExclusionRule";
import type { Matcher, PatternBuilderState, TagBuilderState } from "Models/Matcher";
import type { Rule } from "Models/Rule";
import { TAG_PATTERN_MODE_LABELS, TEXT_PATTERN_MODE_LABELS } from "Utils/PatternBuilderUtil";

/**
 * Turns common regex constructs into plain-language placeholders for display only -
 * e.g. "#areas/uu/course/(.+)" reads as "#areas/uu/course/‹anything›". Never touches
 * the actual stored pattern or matching behavior, purely cosmetic for the collapsed
 * card summary and the "reads as" hint under a pattern field.
 */
export function humanizePattern(pattern: string): string {
	if (pattern === "") return pattern;
	let result = pattern;
	result = result.replace(/\(\.\*\)|\(\.\+\)|\(\[\^\/\]\+\)|\(\[\^\/\]\*\)/g, "‹anything›");
	result = result.replace(/\(\\d\+\)|\(\\d\*\)/g, "‹number›");
	// Any other capture group left over still reads better as a plain-language placeholder than raw regex syntax.
	result = result.replace(/\(([^()]*)\)/g, "‹$1›");
	return result;
}

function quote(value: string): string {
	return `"${value}"`;
}

/** Plain-language phrasing for a fileName-style simple-builder value (base + Exact/Starts with/...), when in effect - otherwise the raw pattern, humanized. */
function describeTextValue(pattern: string, builder?: PatternBuilderState): string {
	if (builder) {
		if (builder.mode === "exact") return quote(builder.base);
		return `${TEXT_PATTERN_MODE_LABELS[builder.mode].toLowerCase()} ${quote(builder.base)}`;
	}
	return quote(humanizePattern(pattern));
}

/** Same idea as `describeTextValue`, for one tag's simple-builder value (base + Exact tag/subtags). */
function describeTagValue(tag: string, builder?: TagBuilderState): string {
	if (builder) {
		return builder.mode === "subtags" ? `${TAG_PATTERN_MODE_LABELS.subtags.toLowerCase()} of ${quote(builder.base)}` : quote(builder.base);
	}
	return quote(humanizePattern(tag));
}

/** One-line, plain-language description of what a Matcher (Rule or ExclusionRule) checks for. */
export function describeMatcher(matcher: Matcher): string {
	switch (matcher.matchType) {
		case "fileName":
			return matcher.pattern === "" ? "file name (not set)" : `file name matches ${describeTextValue(matcher.pattern, matcher.patternBuilder)}`;
		case "tag": {
			const nonEmpty = matcher.tags.map((t, i) => ({ t, i })).filter(({ t }) => t !== "");
			if (nonEmpty.length === 0) return "tag (not set)";
			if (nonEmpty.length === 1) return `tag matches ${describeTagValue(nonEmpty[0].t, matcher.tagBuilders?.[nonEmpty[0].i])}`;
			const joiner = matcher.matchMode === "all" ? "all of" : "any of";
			return `tag matches ${joiner} ${nonEmpty.map(({ t, i }) => describeTagValue(t, matcher.tagBuilders?.[i])).join(", ")}`;
		}
		case "frontmatter":
			if (matcher.frontmatterField === "" || matcher.pattern === "") return "frontmatter field (not set)";
			return `frontmatter "${matcher.frontmatterField}" matches ${quote(humanizePattern(matcher.pattern))}`;
	}
}

function joinFolders(parent: string, child: string): string {
	const trimmedChild = child.trim();
	if (trimmedChild === "" || trimmedChild === "./") return parent;
	if (parent === "") return trimmedChild;
	return `${parent.replace(/\/+$/, "")}/${trimmedChild.replace(/^\/+/, "")}`;
}

export interface RuleSummaryLine {
	depth: number;
	text: string;
}

/**
 * Flattens a rule and (recursively) its sub-rules into one line per rule, each
 * describing its condition and resolved destination - depth-indented so the whole
 * chain reads as an overview of how notes route through it. Used for a collapsed
 * card's summary banner.
 */
export function describeRuleTree(rule: Rule, parentPath = "", depth = 0): RuleSummaryLine[] {
	const path = joinFolders(parentPath, rule.folder);
	let destination = path === "" ? "(no destination set)" : path;
	if (rule.folderBuilder?.subfolder) {
		destination = `${destination.replace(/\/\$1$/, "")} (+ subfolder named after the match)`;
	}
	const lines: RuleSummaryLine[] = [{ depth, text: `${describeMatcher(rule)} → ${destination}` }];
	for (const sub of rule.subRules) lines.push(...describeRuleTree(sub, path, depth + 1));
	return lines;
}

/** One-line description of an exclusion for its collapsed card summary. */
export function describeExclusion(exclusion: ExclusionRule): string {
	return `Never moves notes where ${describeMatcher(exclusion)}`;
}
