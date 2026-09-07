import type { MatchStrategy } from "Models/MatchStrategy";

export class MovingRule {
	public regex: string;
	public folder: string;
	/** Per-rule override of the global fuzzy-folder-match strategy. Undefined = use global default. */
	public matchStrategy?: MatchStrategy;
	/** Path to a template note applied (as a folder note) when this rule causes a brand-new folder to be created. */
	public templatePath?: string;

	constructor(regex?: string, folder?: string, matchStrategy?: MatchStrategy, templatePath?: string) {
		this.regex = regex || "";
		this.folder = folder || "";
		this.matchStrategy = matchStrategy;
		this.templatePath = templatePath;
	}
}
