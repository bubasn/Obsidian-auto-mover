import { createMatcher, type Matcher } from "./Matcher";
import type { MatchType } from "./MatchType";

/**
 * A single exclusion: "if this note matches <Matcher>, never move or consider it".
 * Deliberately flat (no folder, no sub-rules, no advanced options) - unlike a
 * routing Rule, an exclusion only ever needs one condition to decide "skip this",
 * so nesting would add complexity without adding anything it can express.
 */
export class ExclusionRule implements Matcher {
	public matchType: MatchType;
	public pattern: string;
	public tags: string[];
	public matchMode: Matcher["matchMode"];
	public frontmatterField: string;

	constructor(matcher?: Partial<Matcher>) {
		const base = createMatcher(matcher?.matchType);
		this.matchType = base.matchType;
		this.pattern = matcher?.pattern ?? base.pattern;
		this.tags = matcher?.tags && matcher.tags.length > 0 ? matcher.tags : base.tags;
		this.matchMode = matcher?.matchMode ?? base.matchMode;
		this.frontmatterField = matcher?.frontmatterField ?? base.frontmatterField;
	}
}
