import { describe, expect, it, vi } from "vitest";
import { Rule } from "Models/Rule";
import loggerUtil from "Utils/LoggerUtil";
import matcherUtil, { type NoteContext } from "Utils/MatcherUtil";
import ruleEngineUtil from "Utils/RuleEngineUtil";

function note(partial: Partial<NoteContext>): NoteContext {
	return { fileName: "note.md", filePath: "note.md", tags: [], ...partial };
}

describe("frontmatter matching", () => {
	const projectRule = new Rule({ matchType: "frontmatter", frontmatterField: "Project", pattern: "^Website$" }, "Projects/Website");

	it("finds the field regardless of key case, like the original AutoMover's Project/project", () => {
		expect(matcherUtil.matches(projectRule, note({ frontmatter: { project: "Website" } }))).toBe(true);
	});

	it("prefers the exactly-cased key when both exist", () => {
		expect(matcherUtil.matches(projectRule, note({ frontmatter: { project: "Other", Project: "Website" } }))).toBe(true);
	});

	it("matches any entry of a list value and captures from it", () => {
		const rule = new Rule({ matchType: "frontmatter", frontmatterField: "course", pattern: "^UU-(.+)$" }, "Courses/$1");
		const ctx = note({ frontmatter: { course: ["misc", "UU-1DL042"] } });
		expect(ruleEngineUtil.resolveDestination(rule, ctx).path).toBe("Courses/1DL042");
	});
});

describe("frontmatter object values (OPEN-14)", () => {
	it("an object value never matches as '[object Object]'", () => {
		const rule = new Rule({ matchType: "frontmatter", frontmatterField: "meta", pattern: "object" }, "X");
		expect(matcherUtil.matches(rule, note({ frontmatter: { meta: { a: 1 } } }))).toBe(false);
		expect(matcherUtil.matches(rule, note({ frontmatter: { meta: [{ a: 1 }, "object"] } }))).toBe(true);
	});
});

describe("tag matching", () => {
	it("AND requires every pattern, OR any of them", () => {
		const and = new Rule({ matchType: "tag", tags: ["^#a$", "^#b$"], matchMode: "all" }, "X");
		const or = new Rule({ matchType: "tag", tags: ["^#a$", "^#b$"], matchMode: "any" }, "X");
		expect(matcherUtil.matches(and, note({ tags: ["#a"] }))).toBe(false);
		expect(matcherUtil.matches(and, note({ tags: ["#b", "#a"] }))).toBe(true);
		expect(matcherUtil.matches(or, note({ tags: ["#b"] }))).toBe(true);
		expect(matcherUtil.matches(or, note({ tags: [] }))).toBe(false);
	});

	it("ignores letter case, like Obsidian's own tags (OPEN-01)", () => {
		const rule = new Rule({ matchType: "tag", tags: ["^#important$"] }, "X");
		expect(matcherUtil.matches(rule, note({ tags: ["#Important"] }))).toBe(true);
		const grouped = new Rule({ matchType: "tag", tags: ["^#course/(.+)$"] }, "Courses/$1");
		expect(ruleEngineUtil.resolveDestination(grouped, note({ tags: ["#Course/1DL042"] })).path).toBe("Courses/1DL042");
	});

	it("nested tags capture the whole sub-path for $1", () => {
		const rule = new Rule({ matchType: "tag", tags: ["^#course/(.+)$"] }, "Courses/$1");
		expect(ruleEngineUtil.resolveDestination(rule, note({ tags: ["#course/uu/1dl042"] })).path).toBe("Courses/uu/1dl042");
	});
});

describe("invalid and special-character patterns", () => {
	it("an invalid regex never matches and doesn't throw", () => {
		vi.spyOn(loggerUtil, "error").mockImplementation(() => {});
		const rule = new Rule({ matchType: "fileName", pattern: "Scroll (\\d+" }, "X");
		expect(matcherUtil.matches(rule, note({ fileName: "Scroll (1.md" }))).toBe(false);
		const tagRule = new Rule({ matchType: "tag", tags: ["#ok", "[broken"] }, "X");
		expect(matcherUtil.matches(tagRule, note({ tags: ["#ok"] }))).toBe(false);
		vi.restoreAllMocks();
	});

	it("logs an invalid regex once, not on every evaluation (OPEN-08)", () => {
		const error = vi.spyOn(loggerUtil, "error").mockImplementation(() => {});
		const rule = new Rule({ matchType: "fileName", pattern: "Report (\\d+" }, "X");
		for (let i = 0; i < 3; i++) matcherUtil.matches(rule, note({ fileName: `Report ${i}.md` }));
		matcherUtil.getGroupMatches(rule, note({ fileName: "Report 9.md" }));
		expect(error).toHaveBeenCalledTimes(1);
		vi.restoreAllMocks();
	});

	it("unicode and emoji file names match and capture normally", () => {
		const rule = new Rule({ matchType: "fileName", pattern: "^Möte (.+?)\\.md$" }, "Möten/$1");
		const ctx = note({ fileName: "Möte 🍎 planering.md" });
		expect(ruleEngineUtil.resolveDestination(rule, ctx).path).toBe("Möten/🍎 planering");
	});
});

describe("rule order and sub-rules", () => {
	it("the first matching top-level rule wins; disabled and folder-less rules are skipped", () => {
		const disabled = new Rule({ matchType: "fileName", pattern: "Invoice" }, "Disabled");
		disabled.enabled = false;
		const noFolder = new Rule({ matchType: "fileName", pattern: "Invoice" }, "");
		const first = new Rule({ matchType: "fileName", pattern: "Invoice" }, "First");
		const second = new Rule({ matchType: "fileName", pattern: "Invoice" }, "Second");
		expect(ruleEngineUtil.findMatchingRule([disabled, noFolder, first, second], note({ fileName: "Invoice.md" }))?.rule).toBe(first);
	});

	it("a sub-rule nests under its parent, './' keeps the parent folder, and a miss stays at the parent", () => {
		const meeting = new Rule({ matchType: "tag", tags: ["^#meeting$"] }, "Meetings");
		const keep = new Rule({ matchType: "tag", tags: ["^#keep$"] }, "./");
		const parent = new Rule({ matchType: "frontmatter", frontmatterField: "Project", pattern: "^X$" }, "Projects/X", [meeting, keep]);
		const fm = { Project: "X" };
		expect(ruleEngineUtil.resolveDestination(parent, note({ frontmatter: fm, tags: ["#meeting"] })).path).toBe("Projects/X/Meetings");
		expect(ruleEngineUtil.resolveDestination(parent, note({ frontmatter: fm, tags: ["#keep"] })).path).toBe("Projects/X");
		expect(ruleEngineUtil.resolveDestination(parent, note({ frontmatter: fm })).path).toBe("Projects/X");
	});

	it("a sub-rule inherits its parent's match strategy and auto-create override", () => {
		const sub = new Rule({ matchType: "tag", tags: ["^#a$"] }, "Sub");
		const parent = new Rule({ matchType: "fileName", pattern: "." }, "P", [sub], "contains");
		parent.autoCreateFolders = false;
		const result = ruleEngineUtil.resolveDestination(parent, note({ tags: ["#a"] }));
		expect(result.matchStrategy).toBe("contains");
		expect(result.autoCreateFolders).toBe(false);
	});
});
