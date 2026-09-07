import type { MatchStrategy } from "./MatchStrategy";
import { createMatcher, type Matcher } from "./Matcher";
import type { MatchType } from "./MatchType";

/**
 * A single rule: "if this note matches <Matcher>, move it to <folder>". Rules can
 * carry their own sub-rules (of any match type, to any depth) that only apply once
 * their parent has already matched - the sub-rule's folder is then a path *within*
 * the parent's resolved folder (or, written as "./", the parent's folder itself),
 * so a chain like "frontmatter Project=X" -> "tag=meeting" routes into "X/Meetings"
 * while a plain miss on every sub-rule still lands in "X".
 */
export class Rule implements Matcher {
	public matchType: MatchType;
	public pattern: string;
	public tags: string[];
	public matchMode: Matcher["matchMode"];
	public frontmatterField: string;

	public folder: string;
	/** Per-rule override of the global fuzzy-folder-match strategy. Undefined = use global default (or the parent rule's, for a sub-rule). */
	public matchStrategy?: MatchStrategy;
	/** Path to a template note applied (as a folder note) when this rule causes a brand-new folder to be created. */
	public templatePath?: string;
	public subRules: Rule[];
	/** Whether the sub-rules list is collapsed in the settings UI. */
	public collapsed: boolean;

	constructor(matcher?: Partial<Matcher>, folder?: string, subRules?: Rule[], matchStrategy?: MatchStrategy, templatePath?: string) {
		const base = createMatcher(matcher?.matchType);
		this.matchType = base.matchType;
		this.pattern = matcher?.pattern ?? base.pattern;
		this.tags = matcher?.tags && matcher.tags.length > 0 ? matcher.tags : base.tags;
		this.matchMode = matcher?.matchMode ?? base.matchMode;
		this.frontmatterField = matcher?.frontmatterField ?? base.frontmatterField;

		this.folder = folder ?? "";
		this.matchStrategy = matchStrategy;
		this.templatePath = templatePath;
		this.subRules = subRules ?? [];
		this.collapsed = false;
	}
}
