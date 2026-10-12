import type { MatchStrategy } from "Models/MatchStrategy";
import type { ExclusionRule } from "Models/ExclusionRule";
import type { Rule } from "Models/Rule";
import folderResolverUtil, { normalizeFolderPath, type FolderResolution } from "Utils/FolderResolverUtil";
import matcherUtil, { type NoteContext } from "Utils/MatcherUtil";
import ruleEngineUtil from "Utils/RuleEngineUtil";

export interface PreviewFrontmatterField {
	field: string;
	value: string;
}

export interface PreviewInput {
	/** Tested as a file name against Rules, and as a full path against Exclusions - see the field's own label in the UI. */
	fileNameOrPath: string;
	/** One entry per tag row in the UI, each with or without a leading "#" - mirrors `frontmatterFields`' one-row-per-field shape. */
	tags: string[];
	frontmatterFields: PreviewFrontmatterField[];
}

/** Normalizes one typed tag entry, adding a leading "#" if the user didn't type one. */
export function normalizePreviewTag(tag: string): string {
	const trimmed = tag.trim();
	return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}

export function buildPreviewContext(input: PreviewInput): NoteContext {
	const frontmatter: Record<string, string> = {};
	for (const { field, value } of input.frontmatterFields) {
		if (field.trim() !== "") frontmatter[field.trim()] = value;
	}
	return {
		fileName: input.fileNameOrPath,
		filePath: input.fileNameOrPath,
		tags: input.tags
			.map((tag) => tag.trim())
			.filter((tag) => tag !== "")
			.map(normalizePreviewTag),
		frontmatter,
	};
}

export function isPreviewInputEmpty(input: PreviewInput): boolean {
	return (
		input.fileNameOrPath.trim() === "" &&
		input.tags.every((tag) => tag.trim() === "") &&
		input.frontmatterFields.every((f) => f.field.trim() === "")
	);
}

export interface ShadowedRuleMatch {
	rule: Rule;
	index: number;
}

export interface RulePreviewResult {
	/** Top-level rule first, then whichever sub-rule (recursively) also matched. */
	chain: Rule[];
	/** `chain[0]`'s position in the top-level `rules` list - the number shown on its card and used to phrase the shadowed-rule note. */
	index: number;
	path: string;
	resolution: FolderResolution;
	/** Folder-note template of the deepest matching rule - added only when the move creates the folder. */
	templatePath?: string;
	/** Effective auto-create-folders setting for this match (the matching rule's own override, or the global default) - only meaningful when `resolution.matchType === "created"`. */
	autoCreateFolders: boolean;
	/** Other top-level rules, further down the list, that would *also* match this same input but never get a chance to run since the winning rule (first match wins) already claimed it. Lets "Try it" flag rules that quietly never fire. */
	shadowed: ShadowedRuleMatch[];
}

export interface ExclusionPreviewResult {
	exclusion: ExclusionRule;
	index: number;
}

/**
 * Checks exclusions first (same precedence as the real plugin), then rules.
 * `currentFolder` is where the note is now (the live destination preview passes it; the
 * settings tab's test box has no real note) - with several fuzzy candidates, a note
 * already in one of them stays there, as in a real move.
 */
export function previewMatch(
	ctx: NoteContext,
	rules: Rule[],
	exclusionRules: ExclusionRule[],
	fuzzyEnabled: boolean,
	defaultStrategy: MatchStrategy,
	defaultAutoCreateFolders: boolean,
	currentFolder?: string,
): { excluded: ExclusionPreviewResult } | { rule: RulePreviewResult } | null {
	const excludedIndex = exclusionRules.findIndex((exclusion) => ruleEngineUtil.isExcluded([exclusion], ctx));
	if (excludedIndex !== -1) {
		return { excluded: { exclusion: exclusionRules[excludedIndex], index: excludedIndex } };
	}

	const match = ruleEngineUtil.findMatchingRule(rules, ctx);
	if (match == null) return null;

	const destination = ruleEngineUtil.resolveDestination(match.rule, ctx);
	const normalizedPath = normalizeFolderPath(destination.path);
	const resolution: FolderResolution =
		normalizedPath == null
			? { path: destination.path, matchType: "invalid" }
			: folderResolverUtil.resolve(normalizedPath, {
					fuzzyEnabled,
					matchStrategy: destination.matchStrategy ?? defaultStrategy,
					currentFolder,
				});

	const shadowed: ShadowedRuleMatch[] = [];
	for (let index = match.index + 1; index < rules.length; index++) {
		const candidate = rules[index];
		if (candidate.enabled === false || candidate.folder === "") continue;
		if (matcherUtil.matches(candidate, ctx)) shadowed.push({ rule: candidate, index });
	}

	return {
		rule: {
			chain: destination.chain,
			index: match.index,
			path: destination.path,
			resolution,
			autoCreateFolders: destination.autoCreateFolders ?? defaultAutoCreateFolders,
			templatePath: destination.templatePath,
			shadowed,
		},
	};
}

export function describeResolution(resolution: FolderResolution, autoCreateFolders: boolean): string {
	switch (resolution.matchType) {
		case "exact":
			return `"${resolution.path}" already exists - moves there directly.`;
		case "fuzzy":
			return `Routed into existing similar folder "${resolution.path}" (fuzzy match).`;
		case "created":
			return autoCreateFolders
				? `"${resolution.path}" doesn't exist yet - would be created.`
				: `"${resolution.path}" doesn't exist - move would be skipped (auto-create is off).`;
		case "invalid":
			return `"${resolution.path}" is not a usable folder (contains "..", or a $1/$2 the rule's pattern doesn't capture) - move would be skipped.`;
		case "ambiguous":
			return `Ambiguous: matches ${(resolution.candidates ?? []).map((c) => `"${c}"`).join(", ")} - move would be skipped.`;
	}
}
