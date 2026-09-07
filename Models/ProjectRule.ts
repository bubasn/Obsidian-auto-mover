import { MovingRule } from "./MovingRule";
import type { MatchStrategy } from "./MatchStrategy";

export class ProjectRule {
	public projectName: string;
	public folder: string;
	public rules: Array<MovingRule>;
	public collapsed: boolean;
	/** Per-rule override of the global fuzzy-folder-match strategy, applied when resolving `folder` itself. */
	public matchStrategy?: MatchStrategy;
	/** Path to a template note applied (as a folder note) when the project's own folder is newly created. */
	public templatePath?: string;

	constructor(
		projectName?: string,
		folder?: string,
		rules?: Array<MovingRule>,
		collapsed?: boolean,
		matchStrategy?: MatchStrategy,
		templatePath?: string,
	) {
		this.projectName = projectName || "";
		this.folder = folder || "";
		this.rules = rules || [];
		this.collapsed = collapsed || false;
		this.matchStrategy = matchStrategy;
		this.templatePath = templatePath;
	}
}
