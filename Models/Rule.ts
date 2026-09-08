import type { MatchStrategy } from "./MatchStrategy";
import { createMatcher, type Matcher, type PatternBuilderState, type TagBuilderState } from "./Matcher";
import type { MatchType } from "./MatchType";

/** UI-only simple-builder state behind `folder`: a plain base folder, and whether to route into a subfolder named after the match (appends "/$1"). Undefined falls back to editing `folder` as free text, same as before this existed. */
export interface FolderBuilderState {
	base: string;
	subfolder: boolean;
}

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
	public patternBuilder?: PatternBuilderState;
	public tagBuilders?: (TagBuilderState | undefined)[];

	public folder: string;
	/** UI-only simple-builder state behind `folder`. Undefined (e.g. a rule created before this existed) falls back to editing `folder` as free text, "$1"/"$2" and all. */
	public folderBuilder?: FolderBuilderState;
	/** Optional display name shown in the card header, purely cosmetic - matching still only ever looks at the condition/folder fields below. */
	public name: string;
	/** Whether this rule is considered at all. Undefined (settings saved before this existed) is treated as enabled - see call sites, which check `=== false` rather than truthiness. */
	public enabled: boolean;
	/** Per-rule override of the global fuzzy-folder-match strategy. Undefined = use global default (or the parent rule's, for a sub-rule). */
	public matchStrategy?: MatchStrategy;
	/** Per-rule override of the global "create missing folders" setting. Undefined = use global default (or the parent rule's, for a sub-rule). */
	public autoCreateFolders?: boolean;
	/** Path to a template note applied (as a folder note) when this rule causes a brand-new folder to be created. */
	public templatePath?: string;
	public subRules: Rule[];
	/** Whether the sub-rules list is collapsed in the settings UI. */
	public collapsed: boolean;
	/** Whether this rule's own card (its match/destination fields) is collapsed in the settings UI - independent of `collapsed`, which only affects the sub-rules list below it. */
	public cardCollapsed: boolean;

	constructor(matcher?: Partial<Matcher>, folder?: string, subRules?: Rule[], matchStrategy?: MatchStrategy, templatePath?: string) {
		const base = createMatcher(matcher?.matchType);
		this.matchType = base.matchType;
		this.pattern = matcher?.pattern ?? base.pattern;
		this.tags = matcher?.tags && matcher.tags.length > 0 ? matcher.tags : base.tags;
		this.matchMode = matcher?.matchMode ?? base.matchMode;
		this.frontmatterField = matcher?.frontmatterField ?? base.frontmatterField;
		this.patternBuilder = matcher?.patternBuilder ?? base.patternBuilder;
		this.tagBuilders = matcher?.tagBuilders ?? base.tagBuilders;

		this.folder = folder ?? "";
		this.folderBuilder = undefined;
		this.name = "";
		this.enabled = true;
		this.matchStrategy = matchStrategy;
		this.autoCreateFolders = undefined;
		this.templatePath = templatePath;
		this.subRules = subRules ?? [];
		this.collapsed = false;
		this.cardCollapsed = false;
	}
}
