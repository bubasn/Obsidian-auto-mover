import type { MovingRule } from "Models/MovingRule";
import type { TagRule } from "Models/TagRule";
import loggerUtil from "Utils/LoggerUtil";
import type { TFile } from "obsidian";

class RuleMatcherUtil {
	private static instance: RuleMatcherUtil;
	private regexCache: Map<string, RegExp> = new Map();

	private constructor() {}

	public static getInstance(): RuleMatcherUtil {
		if (!RuleMatcherUtil.instance) {
			RuleMatcherUtil.instance = new RuleMatcherUtil();
		}
		return RuleMatcherUtil.instance;
	}

	private getCompiledRegex(pattern: string): RegExp {
		if (!this.regexCache.has(pattern)) {
			this.regexCache.set(pattern, new RegExp(pattern));
		}
		return this.regexCache.get(pattern)!;
	}

	public getMatchingRuleByName(file: TFile, rules: MovingRule[]): MovingRule | null {
		for (const rule of rules) {
			if (rule.regex == null || rule.regex === "") {
				loggerUtil.error("Rule does not have a regex: ", rule);
				continue;
			}
			if (rule.folder == null || rule.folder === "") {
				loggerUtil.error("Rule does not have a destination folder: ", rule);
				continue;
			}
			if (!this.isValidRegex(rule.regex)) {
				loggerUtil.error("Rule has an invalid regex: ", rule);
				continue;
			}
			const regex = this.getCompiledRegex(rule.regex);
			if (regex.test(file.name)) {
				return rule;
			}
		}
		return null;
	}

	/**
	 * AND/OR-aware tag rule matching. `matchMode === "all"` requires every pattern in
	 * `rule.tags` to match at least one of the note's tags; `"any"` requires only one.
	 */
	public getMatchingTagRule(tags: string[], rules: TagRule[]): TagRule | null {
		for (const rule of rules) {
			if (rule.folder == null || rule.folder === "") {
				loggerUtil.error("Tag Rule does not have a destination folder: ", rule);
				continue;
			}
			const patterns = (rule.tags ?? []).filter((pattern) => pattern != null && pattern !== "");
			if (patterns.length === 0) {
				loggerUtil.error("Tag Rule does not have any tag patterns: ", rule);
				continue;
			}
			const invalidPattern = patterns.find((pattern) => !this.isValidRegex(pattern));
			if (invalidPattern != null) {
				loggerUtil.error(`Tag Rule has an invalid regex pattern "${invalidPattern}": `, rule);
				continue;
			}

			const patternMatches = (pattern: string) => {
				const regex = this.getCompiledRegex(pattern);
				return tags.some((tag) => regex.test(tag));
			};

			const isMatch = rule.matchMode === "all" ? patterns.every(patternMatches) : patterns.some(patternMatches);
			if (isMatch) return rule;
		}
		return null;
	}

	public getGroupMatches(file: TFile, rule: MovingRule): RegExpMatchArray | null {
		const regex = this.getCompiledRegex(rule.regex);
		const matches = file.name.match(regex);
		return matches;
	}

	/**
	 * Capture groups for a TagRule are always sourced from `rule.tags[0]` (the rule's
	 * primary pattern), whichever note tag it matched - not from whichever pattern in
	 * an AND/OR rule happened to match, so $1/$2 substitution stays predictable.
	 */
	public getGroupMatchesForTagRule(tags: string[], rule: TagRule): RegExpMatchArray | null {
		const primaryPattern = rule.tags?.[0];
		if (primaryPattern == null || primaryPattern === "" || !this.isValidRegex(primaryPattern)) return null;
		const regex = this.getCompiledRegex(primaryPattern);
		for (const tag of tags) {
			const matches = tag.match(regex);
			if (matches) {
				return matches;
			}
		}
		return null;
	}

	private isValidRegex(pattern: string): boolean {
		try {
			new RegExp(pattern);
			return true;
		} catch (e) {
			if (e instanceof SyntaxError) {
				loggerUtil.error(`Invalid regex pattern: ${e.message}`);
			}
			return false;
		}
	}

	/**
	 * Substitutes $1, $2, ... in `folder` using the actual capture groups the regex
	 * engine found in `matches` (matches[0] is the full match, matches[1..n] are the
	 * groups) - rather than re-deriving a group count from the pattern string, which
	 * previously miscounted non-capturing groups/lookarounds like `(?:...)`.
	 */
	public constructFinalDesinationPath(rule: { folder: string }, matches: RegExpMatchArray): string {
		let folderPath = rule.folder;
		for (let i = 1; i < matches.length; i++) {
			folderPath = folderPath.replace(`$${i}`, matches[i] ?? "");
		}
		return folderPath;
	}

	public isRegexGrouped(rule: { folder: string }): boolean {
		return this.doesDestinationUseGroups(rule);
	}

	private doesDestinationUseGroups(rule: { folder: string }): boolean {
		return /\$\d/.test(rule.folder);
	}
}

const ruleMatcherUtil = RuleMatcherUtil.getInstance();
export default ruleMatcherUtil;
