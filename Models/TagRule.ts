import type { MatchStrategy } from "./MatchStrategy";

export type TagMatchMode = "any" | "all";

/**
 * A tag rule that can require one or more tag patterns.
 *
 * `tags[0]` is treated as the "primary" pattern: when the destination `folder`
 * uses capture groups ($1, $2, ...), they are always taken from whichever tag
 * matched `tags[0]`'s pattern - not from whichever pattern happened to match,
 * so multi-tag rules stay predictable.
 */
export class TagRule {
	public tags: string[];
	public matchMode: TagMatchMode;
	public folder: string;
	public matchStrategy?: MatchStrategy;
	public templatePath?: string;

	constructor(
		tags?: string[],
		matchMode?: TagMatchMode,
		folder?: string,
		matchStrategy?: MatchStrategy,
		templatePath?: string,
	) {
		this.tags = tags && tags.length > 0 ? tags : [""];
		this.matchMode = matchMode || "any";
		this.folder = folder || "";
		this.matchStrategy = matchStrategy;
		this.templatePath = templatePath;
	}
}
