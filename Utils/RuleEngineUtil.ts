import type { MatchStrategy } from "Models/MatchStrategy";
import type { ExclusionRule } from "Models/ExclusionRule";
import type { Rule } from "Models/Rule";
import matcherUtil, { type NoteContext } from "Utils/MatcherUtil";

export interface DestinationResolution {
	/** Final destination folder path, after $1/$2 substitution and sub-rule nesting - not yet resolved against the vault's actual folders (that's FolderResolverUtil's job). */
	path: string;
	matchStrategy?: MatchStrategy;
	autoCreateFolders?: boolean;
	templatePath?: string;
	/** The rule (and, if a sub-rule matched, its chain of ancestors first) that produced this destination - top-level rule first. */
	chain: Rule[];
}

export interface RuleMatch {
	rule: Rule;
	index: number;
}

class RuleEngineUtil {
	private static instance: RuleEngineUtil;
	private constructor() {}

	public static getInstance(): RuleEngineUtil {
		if (!RuleEngineUtil.instance) {
			RuleEngineUtil.instance = new RuleEngineUtil();
		}
		return RuleEngineUtil.instance;
	}

	/** First top-level rule (in order) that matches this note, if any. */
	public findMatchingRule(rules: Rule[], ctx: NoteContext): RuleMatch | null {
		for (let index = 0; index < rules.length; index++) {
			const rule = rules[index];
			if (rule.enabled === false || rule.folder === "") continue;
			if (matcherUtil.matches(rule, ctx)) return { rule, index };
		}
		return null;
	}

	public isExcluded(exclusionRules: ExclusionRule[], ctx: NoteContext): boolean {
		return exclusionRules.some(
			(exclusion) => exclusion.enabled !== false && matcherUtil.matches(exclusion, ctx, { fileNameSource: "path" }),
		);
	}

	private joinFolders(parent: string, child: string): string {
		if (child === "" || child === "./") return parent;
		return `${parent.replace(/\/+$/, "")}/${child.replace(/^\/+/, "")}`;
	}

	private ownSegment(rule: Rule, ctx: NoteContext): string {
		if (!matcherUtil.isTemplateGrouped(rule.folder)) return rule.folder;
		const matches = matcherUtil.getGroupMatches(rule, ctx);
		if (!matches) return rule.folder;
		if (matches.length > 1) return matcherUtil.substituteGroups(rule.folder, matches);
		// The rule's own condition has no capturing group to source $1 from (e.g. "Exact
		// tag"/"Exact match" instead of "Starts with"/"This tag's subtags") - there's
		// nothing to extract, so fall back to the whole matched text instead of leaving a
		// literal "$1" in the destination path. Tags keep their content but drop the
		// leading "#", since a folder named "#important" reads oddly next to "important".
		const whole = rule.matchType === "tag" ? matches[0].replace(/^#/, "") : matches[0];
		return rule.folder.split("$1").join(whole);
	}

	/**
	 * Resolves the final destination for a rule that has already been confirmed to
	 * match `ctx`, descending into whichever sub-rule (recursively) also matches -
	 * the first matching sub-rule at each level wins, same as top-level rules. A
	 * sub-rule folder of "./" (or "") means "stay at the parent's resolved folder".
	 * `inheritedMatchStrategy`/`inheritedAutoCreateFolders` carry the nearest
	 * ancestor's override down so a sub-rule that doesn't set its own still gets it,
	 * per `Rule.matchStrategy`'s doc comment ("or the parent rule's, for a sub-rule")
	 * - only a sub-rule with no ancestor override at all falls through to the global
	 * default.
	 */
	public resolveDestination(
		rule: Rule,
		ctx: NoteContext,
		parentPath: string | null = null,
		chain: Rule[] = [],
		inheritedMatchStrategy?: MatchStrategy,
		inheritedAutoCreateFolders?: boolean,
	): DestinationResolution {
		const resolvedPath = parentPath == null ? this.ownSegment(rule, ctx) : this.joinFolders(parentPath, this.ownSegment(rule, ctx));
		const nextChain = [...chain, rule];
		const effectiveMatchStrategy = rule.matchStrategy ?? inheritedMatchStrategy;
		const effectiveAutoCreateFolders = rule.autoCreateFolders ?? inheritedAutoCreateFolders;

		for (const sub of rule.subRules) {
			if (sub.enabled === false) continue;
			if (matcherUtil.matches(sub, ctx)) {
				return this.resolveDestination(sub, ctx, resolvedPath, nextChain, effectiveMatchStrategy, effectiveAutoCreateFolders);
			}
		}

		return {
			path: resolvedPath,
			matchStrategy: effectiveMatchStrategy,
			autoCreateFolders: effectiveAutoCreateFolders,
			templatePath: rule.templatePath,
			chain: nextChain,
		};
	}
}

const ruleEngineUtil = RuleEngineUtil.getInstance();
export default ruleEngineUtil;
