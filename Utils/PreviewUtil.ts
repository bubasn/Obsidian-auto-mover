import type { MatchStrategy } from "Models/MatchStrategy";
import type { MovingRule } from "Models/MovingRule";
import type { TagRule } from "Models/TagRule";
import folderResolverUtil, { type FolderResolution } from "Utils/FolderResolverUtil";
import ruleMatcherUtil from "Utils/RuleMatcherUtil";
import type { TFile } from "obsidian";

export interface RuleMatchPreview {
	/** Index into the rule list that was passed in, so the caller can highlight that card. */
	matchedIndex: number;
	/** The destination as computed from the rule (after $1/$2 regex-group substitution, before folder resolution). */
	computedPath: string;
	/** Where the file would actually land once fuzzy folder matching is applied. */
	resolution: FolderResolution;
}

/**
 * Dry-runs the same "does this rule apply, and where would the file end up" logic
 * `main.ts` uses to actually move files - reused here so the settings UI can preview
 * results without touching the vault. Returns null when no rule in the list matches.
 */
function previewMatch<R extends { folder: string; matchStrategy?: MatchStrategy }>(
	rules: R[],
	findMatch: (rules: R[]) => R | null,
	getGroupMatches: (rule: R) => RegExpMatchArray | null,
	fuzzyEnabled: boolean,
	defaultStrategy: MatchStrategy,
): RuleMatchPreview | null {
	const rule = findMatch(rules);
	if (rule == null) return null;

	const matchedIndex = rules.indexOf(rule);
	const computedPath = ruleMatcherUtil.isRegexGrouped(rule)
		? (() => {
				const matches = getGroupMatches(rule);
				return matches ? ruleMatcherUtil.constructFinalDesinationPath(rule, matches) : rule.folder;
			})()
		: rule.folder;

	const resolution = folderResolverUtil.resolve(computedPath, {
		fuzzyEnabled,
		matchStrategy: rule.matchStrategy ?? defaultStrategy,
	});

	return { matchedIndex, computedPath, resolution };
}

export function previewMovingRuleMatch(
	fileName: string,
	rules: MovingRule[],
	fuzzyEnabled: boolean,
	defaultStrategy: MatchStrategy,
): RuleMatchPreview | null {
	const fakeFile = { name: fileName } as TFile;
	return previewMatch(
		rules,
		(rs) => ruleMatcherUtil.getMatchingRuleByName(fakeFile, rs),
		(rule) => ruleMatcherUtil.getGroupMatches(fakeFile, rule),
		fuzzyEnabled,
		defaultStrategy,
	);
}

/** Splits a free-typed "#foo, #bar baz" preview input into individual tag strings, each prefixed with "#". */
export function parsePreviewTags(input: string): string[] {
	return input
		.split(/[,\s]+/)
		.map((tag) => tag.trim())
		.filter((tag) => tag !== "")
		.map((tag) => (tag.startsWith("#") ? tag : `#${tag}`));
}

export function previewTagRuleMatch(
	tagsInput: string,
	rules: TagRule[],
	fuzzyEnabled: boolean,
	defaultStrategy: MatchStrategy,
): RuleMatchPreview | null {
	const tags = parsePreviewTags(tagsInput);
	if (tags.length === 0) return null;
	return previewMatch(
		rules,
		(rs) => ruleMatcherUtil.getMatchingTagRule(tags, rs),
		(rule) => ruleMatcherUtil.getGroupMatchesForTagRule(tags, rule),
		fuzzyEnabled,
		defaultStrategy,
	);
}

export function describeResolution(resolution: FolderResolution): string {
	switch (resolution.matchType) {
		case "exact":
			return `"${resolution.path}" already exists - moves there directly.`;
		case "fuzzy":
			return `Routed into existing similar folder "${resolution.path}" (fuzzy match).`;
		case "created":
			return `"${resolution.path}" doesn't exist yet - would be created.`;
		case "ambiguous":
			return `Ambiguous: matches ${(resolution.candidates ?? []).map((c) => `"${c}"`).join(", ")} - move would be skipped.`;
	}
}
