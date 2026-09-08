import { createMatcher, type Matcher, type PatternBuilderState, type TagBuilderState } from "./Matcher";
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
	public patternBuilder?: PatternBuilderState;
	public tagBuilders?: (TagBuilderState | undefined)[];
	/** Whether this exclusion's card is collapsed in the settings UI. */
	public collapsed: boolean;
	/** Optional display name shown in the card header, purely cosmetic. */
	public name: string;
	/** Whether this exclusion is considered at all. Undefined (settings saved before this existed) is treated as enabled - see call sites, which check `=== false` rather than truthiness. */
	public enabled: boolean;

	constructor(matcher?: Partial<Matcher>) {
		const base = createMatcher(matcher?.matchType);
		this.matchType = base.matchType;
		this.pattern = matcher?.pattern ?? base.pattern;
		this.tags = matcher?.tags && matcher.tags.length > 0 ? matcher.tags : base.tags;
		this.matchMode = matcher?.matchMode ?? base.matchMode;
		this.frontmatterField = matcher?.frontmatterField ?? base.frontmatterField;
		this.patternBuilder = matcher?.patternBuilder ?? base.patternBuilder;
		this.tagBuilders = matcher?.tagBuilders ?? base.tagBuilders;
		this.collapsed = false;
		this.name = "";
		this.enabled = true;
	}
}
