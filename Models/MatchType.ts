export type MatchType = "fileName" | "tag" | "frontmatter";

export const MATCH_TYPES: MatchType[] = ["fileName", "tag", "frontmatter"];

export const MATCH_TYPE_LABELS: Record<MatchType, string> = {
	fileName: "File name",
	tag: "Tag",
	frontmatter: "Frontmatter field",
};
