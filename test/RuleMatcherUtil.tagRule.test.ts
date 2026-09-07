import { describe, expect, it } from "vitest";
import ruleMatcherUtil from "Utils/RuleMatcherUtil";
import { TagRule } from "Models/TagRule";

describe("RuleMatcherUtil.getMatchingTagRule", () => {
	it("OR mode matches when at least one listed tag is present", () => {
		const rule = new TagRule(["#urgent", "#work"], "any", "Inbox");
		expect(ruleMatcherUtil.getMatchingTagRule(["#personal", "#work"], [rule])).toBe(rule);
		expect(ruleMatcherUtil.getMatchingTagRule(["#personal"], [rule])).toBeNull();
	});

	it("AND mode matches only when every listed tag is present", () => {
		const rule = new TagRule(["#urgent", "#work"], "all", "Inbox");
		expect(ruleMatcherUtil.getMatchingTagRule(["#urgent", "#work", "#extra"], [rule])).toBe(rule);
		expect(ruleMatcherUtil.getMatchingTagRule(["#urgent"], [rule])).toBeNull();
	});

	it("evaluates rules first-match-wins, top to bottom", () => {
		const first = new TagRule(["#work"], "any", "First");
		const second = new TagRule(["#work"], "any", "Second");
		expect(ruleMatcherUtil.getMatchingTagRule(["#work"], [first, second])).toBe(first);
	});

	it("skips a rule with an invalid regex pattern and falls through", () => {
		const bad = new TagRule(["(unclosed"], "any", "Bad");
		const good = new TagRule(["#ok"], "any", "Good");
		expect(ruleMatcherUtil.getMatchingTagRule(["#ok"], [bad, good])).toBe(good);
	});

	it("sources capture groups from the rule's primary (first) tag pattern", () => {
		const rule = new TagRule(["#areas/uu/course/(.+)"], "any", "Courses/$1");
		const matches = ruleMatcherUtil.getGroupMatchesForTagRule(["#areas/uu/course/1dl042"], rule);
		expect(matches).not.toBeNull();
		expect(ruleMatcherUtil.constructFinalDesinationPath(rule, matches!)).toBe("Courses/1dl042");
	});

	it("substitutes capture groups correctly even with a non-capturing group in the pattern", () => {
		// Regression test: the old getUnnamedGroups() counted every literal "(" including
		// non-capturing groups, which mis-numbered $1/$2 substitution.
		const rule = new TagRule(["#(?:areas|projects)/course/(.+)"], "any", "Courses/$1");
		const matches = ruleMatcherUtil.getGroupMatchesForTagRule(["#areas/course/1dl042"], rule);
		expect(matches).not.toBeNull();
		expect(ruleMatcherUtil.constructFinalDesinationPath(rule, matches!)).toBe("Courses/1dl042");
	});
});
