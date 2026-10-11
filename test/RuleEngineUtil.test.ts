import { describe, expect, it } from "vitest";
import { Rule } from "Models/Rule";
import ruleEngineUtil from "Utils/RuleEngineUtil";
import type { NoteContext } from "Utils/MatcherUtil";

function ctx(tags: string[], fileName = "note.md"): NoteContext {
	return { fileName, filePath: fileName, tags };
}

describe("RuleEngineUtil.resolveDestination", () => {
	it("sources $1 from whichever OR tag pattern actually matched, not only the first", () => {
		const rule = new Rule({ matchType: "tag", tags: ["^#course/(.+)$", "^#class/(.+)$"], matchMode: "any" }, "Courses/$1");
		const note = ctx(["#class/1DL042"]);
		expect(ruleEngineUtil.findMatchingRule([rule], note)?.rule).toBe(rule);
		expect(ruleEngineUtil.resolveDestination(rule, note).path).toBe("Courses/1DL042");
	});

	it("still prefers the primary (first) pattern when both match", () => {
		const rule = new Rule({ matchType: "tag", tags: ["^#course/(.+)$", "^#class/(.+)$"], matchMode: "any" }, "Courses/$1");
		const note = ctx(["#class/B", "#course/A"]);
		expect(ruleEngineUtil.resolveDestination(rule, note).path).toBe("Courses/A");
	});
});
