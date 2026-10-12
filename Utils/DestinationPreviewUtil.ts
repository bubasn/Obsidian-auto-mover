import type { Rule } from "Models/Rule";
import type { AutoMoverSettings } from "Settings/Settings";
import type { NoteContext } from "Utils/MatcherUtil";
import ruleEngineUtil from "Utils/RuleEngineUtil";
import { previewMatch } from "Utils/PreviewUtil";

/**
 * What the live destination preview (the card in the note view) shows for one note.
 *
 * - "ok" (green): it moves into a folder that exists, or it's already there.
 * - "create" (orange): it moves, but the folder (or part of it) is created first.
 * - "blocked" (red): a rule matches, but the move is skipped - see `detail` for why.
 * - "excluded" (grey): a rule matches, but an exclusion keeps the note where it is.
 */
export type DestinationTone = "ok" | "create" | "blocked" | "excluded";

export interface DestinationSegment {
	name: string;
	/** True when this folder doesn't exist yet. */
	isNew: boolean;
}

export interface DestinationPreview {
	tone: DestinationTone;
	/** "Will move to", "Already in its folder" or "Won't move". */
	headline: string;
	/** The folder the note goes to (or would go to), split for the breadcrumb. Empty when there is no usable folder. */
	segments: DestinationSegment[];
	/** Full folder path - what `segments` spell out. */
	path: string;
	/** One sentence on the folder: exists, fuzzy match, will be created, or why the move is skipped. */
	detail: string;
	/** Which rule (and sub-rules) matched, e.g. `Rule 2 "Courses" › "Important"`. */
	ruleLabel: string;
	/** When the move happens, given the current triggers. Empty when nothing moves. */
	when: string;
	/** The note is already in the folder the rules pick. */
	inPlace: boolean;
}

export interface DestinationPreviewDeps {
	/** Whether a folder exists at this vault path. */
	folderExists: (path: string) => boolean;
	/** Whether `folderPath` already holds a file or folder named `name` (ignoring case). */
	hasNameClash: (folderPath: string, name: string) => boolean;
}

type PreviewSettings = Pick<
	AutoMoverSettings,
	"rules" | "exclusionRules" | "fuzzyFolderMatching" | "defaultMatchStrategy" | "autoCreateFolders" | "moveOnOpen" | "moveOnSave" | "automaticMoving" | "timer"
>;

function ruleName(rule: Rule): string {
	return rule.name.trim() !== "" ? `"${rule.name.trim()}"` : "";
}

/** `Rule 2 "Courses" › "Important"`, or `Rule 2 › sub-rule 1` for unnamed sub-rules. */
export function describeRuleChain(chain: Rule[], topIndex: number): string {
	const parts = [`Rule ${topIndex + 1}${ruleName(chain[0]) ? ` ${ruleName(chain[0])}` : ""}`];
	for (let depth = 1; depth < chain.length; depth++) {
		const sub = chain[depth];
		parts.push(ruleName(sub) || `sub-rule ${chain[depth - 1].subRules.indexOf(sub) + 1}`);
	}
	return parts.join(" › ");
}

export type BreadcrumbItem = DestinationSegment | { collapsed: string[] };

/**
 * Shortens a deep path for the card: the first folder, then "…", then the last ones.
 * Folders that don't exist yet are never hidden. `collapsed` holds the hidden names.
 */
export function collapseSegments(segments: DestinationSegment[], maxVisible = 4): BreadcrumbItem[] {
	if (segments.length <= maxVisible) return segments;
	const firstNew = segments.findIndex((s) => s.isNew);
	const tailStart = Math.min(segments.length - (maxVisible - 1), firstNew === -1 ? Infinity : firstNew);
	if (tailStart <= 1) return segments;
	return [segments[0], { collapsed: segments.slice(1, tailStart).map((s) => s.name) }, ...segments.slice(tailStart)];
}

/** Plain-language "when does this move", from whichever triggers are on. */
export function describeWhen(settings: Pick<PreviewSettings, "moveOnOpen" | "moveOnSave" | "automaticMoving" | "timer">): string {
	if (settings.moveOnSave) return "Moves when the note is saved.";
	if (settings.moveOnOpen) return "Moves the next time you open the note.";
	if (settings.automaticMoving && settings.timer != null && settings.timer > 0) return "Moves on the next timer run.";
	return "Moves when you run \"Move files\".";
}

function splitSegments(path: string, folderExists: (path: string) => boolean): DestinationSegment[] {
	const names = path.split("/").filter((s) => s !== "");
	return names.map((name, i) => ({ name, isNew: !folderExists(names.slice(0, i + 1).join("/")) }));
}

/**
 * Works out where a note would go, with the same order and checks a real move uses:
 * exclusions, the first matching rule and its sub-rules, folder resolution (exact,
 * fuzzy, created or ambiguous), auto-create, and the duplicate-name check. Returns null
 * when no rule matches - the preview then stays hidden.
 */
export function buildDestinationPreview(
	ctx: NoteContext,
	currentFolder: string,
	settings: PreviewSettings,
	deps: DestinationPreviewDeps,
): DestinationPreview | null {
	const result = previewMatch(
		ctx,
		settings.rules,
		settings.exclusionRules,
		settings.fuzzyFolderMatching,
		settings.defaultMatchStrategy,
		settings.autoCreateFolders,
		currentFolder,
	);
	if (result == null) return null;

	if ("excluded" in result) {
		// Only worth showing if a rule would otherwise have moved it.
		const match = ruleEngineUtil.findMatchingRule(settings.rules, ctx);
		if (match == null) return null;
		const destination = ruleEngineUtil.resolveDestination(match.rule, ctx);
		const name = result.excluded.exclusion.name.trim();
		return {
			tone: "excluded",
			headline: "Won't move",
			segments: [],
			path: "",
			detail: `Excluded by exclusion ${result.excluded.index + 1}${name ? ` "${name}"` : ""}, so it stays where it is.`,
			ruleLabel: describeRuleChain(destination.chain, match.index),
			when: "",
			inPlace: false,
		};
	}

	const { resolution, autoCreateFolders, templatePath } = result.rule;
	const ruleLabel = describeRuleChain(result.rule.chain, result.rule.index);
	const when = describeWhen(settings);
	const blocked = (detail: string, path = resolution.path): DestinationPreview => ({
		tone: "blocked",
		headline: "Won't move",
		segments: path === "" ? [] : splitSegments(path, deps.folderExists),
		path,
		detail,
		ruleLabel,
		when: "",
		inPlace: false,
	});

	switch (resolution.matchType) {
		case "invalid":
			return blocked(
				`The rule's folder "${result.rule.path}" can't be used (it has "..", or a $1/$2 the pattern doesn't capture).`,
				"",
			);
		case "ambiguous": {
			// The candidates are siblings, so their names are enough.
			const candidates = (resolution.candidates ?? []).map((c) => `"${c.split("/").pop()}"`).join(", ");
			return blocked(`Several folders match: ${candidates}. Rename one, or make the rule's folder more specific.`, "");
		}
		case "created":
			if (!autoCreateFolders) return blocked("This folder doesn't exist, and creating folders is off for this rule.");
			break;
	}

	const path = resolution.path;
	if (path === currentFolder) {
		return {
			tone: "ok",
			headline: "Already in its folder",
			segments: splitSegments(path, deps.folderExists),
			path,
			detail: "The note is where the rules want it.",
			ruleLabel,
			when: "",
			inPlace: true,
		};
	}

	if (deps.hasNameClash(path, ctx.fileName)) {
		return blocked(`A file named "${ctx.fileName}" is already in this folder.`);
	}

	if (resolution.matchType === "created") {
		const template = templatePath ? ` A folder note is added from "${templatePath}".` : "";
		return {
			tone: "create",
			headline: "Will move to",
			segments: splitSegments(path, deps.folderExists),
			path,
			detail: `The folders marked "new" don't exist yet and will be created.${template}`,
			ruleLabel,
			when,
			inPlace: false,
		};
	}

	return {
		tone: "ok",
		headline: "Will move to",
		segments: splitSegments(path, deps.folderExists),
		path,
		detail:
			resolution.matchType === "fuzzy"
				? `This folder exists. It's the closest match for "${result.rule.path}".`
				: "This folder exists.",
		ruleLabel,
		when,
		inPlace: false,
	};
}
