import type { MatchStrategy } from "Models/MatchStrategy";
import type { ExclusionRule } from "Models/ExclusionRule";
import type { Rule } from "Models/Rule";
import folderResolverUtil, { type FolderResolution } from "Utils/FolderResolverUtil";
import type { NoteContext } from "Utils/MatcherUtil";
import ruleEngineUtil from "Utils/RuleEngineUtil";

export interface PreviewFrontmatterField {
	field: string;
	value: string;
}

export interface PreviewInput {
	/** Tested as a file name against Rules, and as a full path against Exclusions - see the field's own label in the UI. */
	fileNameOrPath: string;
	/** Raw comma/space separated tags, e.g. "#urgent, #work". */
	tagsInput: string;
	frontmatterFields: PreviewFrontmatterField[];
}

/** Splits a free-typed "#foo, #bar baz" preview input into individual tag strings, each prefixed with "#". */
export function parsePreviewTags(input: string): string[] {
	return input
		.split(/[,\s]+/)
		.map((tag) => tag.trim())
		.filter((tag) => tag !== "")
		.map((tag) => (tag.startsWith("#") ? tag : `#${tag}`));
}

export function buildPreviewContext(input: PreviewInput): NoteContext {
	const frontmatter: Record<string, string> = {};
	for (const { field, value } of input.frontmatterFields) {
		if (field.trim() !== "") frontmatter[field.trim()] = value;
	}
	return {
		fileName: input.fileNameOrPath,
		filePath: input.fileNameOrPath,
		tags: parsePreviewTags(input.tagsInput),
		frontmatter,
	};
}

export function isPreviewInputEmpty(input: PreviewInput): boolean {
	return input.fileNameOrPath.trim() === "" && input.tagsInput.trim() === "" && input.frontmatterFields.every((f) => f.field.trim() === "");
}

export interface RulePreviewResult {
	/** Top-level rule first, then whichever sub-rule (recursively) also matched. */
	chain: Rule[];
	path: string;
	resolution: FolderResolution;
	/** Effective auto-create-folders setting for this match (the matching rule's own override, or the global default) - only meaningful when `resolution.matchType === "created"`. */
	autoCreateFolders: boolean;
}

export interface ExclusionPreviewResult {
	exclusion: ExclusionRule;
	index: number;
}

/** Checks exclusions first (same precedence as the real plugin), then rules. */
export function previewMatch(
	ctx: NoteContext,
	rules: Rule[],
	exclusionRules: ExclusionRule[],
	fuzzyEnabled: boolean,
	defaultStrategy: MatchStrategy,
	defaultAutoCreateFolders: boolean,
): { excluded: ExclusionPreviewResult } | { rule: RulePreviewResult } | null {
	const excludedIndex = exclusionRules.findIndex((exclusion) => ruleEngineUtil.isExcluded([exclusion], ctx));
	if (excludedIndex !== -1) {
		return { excluded: { exclusion: exclusionRules[excludedIndex], index: excludedIndex } };
	}

	const match = ruleEngineUtil.findMatchingRule(rules, ctx);
	if (match == null) return null;

	const destination = ruleEngineUtil.resolveDestination(match.rule, ctx);
	const resolution = folderResolverUtil.resolve(destination.path, {
		fuzzyEnabled,
		matchStrategy: destination.matchStrategy ?? defaultStrategy,
	});

	return {
		rule: {
			chain: destination.chain,
			path: destination.path,
			resolution,
			autoCreateFolders: destination.autoCreateFolders ?? defaultAutoCreateFolders,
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
		case "ambiguous":
			return `Ambiguous: matches ${(resolution.candidates ?? []).map((c) => `"${c}"`).join(", ")} - move would be skipped.`;
	}
}
