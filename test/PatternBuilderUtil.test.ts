import { describe, expect, it } from "vitest";
import { buildTagPattern, buildTextPattern, looksLikeRegex } from "Utils/PatternBuilderUtil";

describe("buildTextPattern", () => {
	it("exact matches the whole string, anchored", () => {
		const pattern = buildTextPattern("Meeting notes.md", "exact");
		expect(new RegExp(pattern).test("Meeting notes.md")).toBe(true);
		expect(new RegExp(pattern).test("Meeting notes 2.md")).toBe(false);
		expect(new RegExp(pattern).test("x Meeting notes.md")).toBe(false);
	});

	it("escapes regex-special characters in the base so they're matched literally", () => {
		const pattern = buildTextPattern("Draft (v2).md", "exact");
		expect(new RegExp(pattern).test("Draft (v2).md")).toBe(true);
		expect(new RegExp(pattern).test("Draft v2.md")).toBe(false);
	});

	it("startsWith captures the remainder as group 1", () => {
		const pattern = buildTextPattern("Scroll ", "startsWith");
		const m = "Scroll 42".match(new RegExp(pattern));
		expect(m?.[1]).toBe("42");
	});

	it("endsWith captures the prefix as group 1", () => {
		const pattern = buildTextPattern(".md", "endsWith");
		const m = "Meeting notes.md".match(new RegExp(pattern));
		expect(m?.[1]).toBe("Meeting notes");
	});

	it("contains matches anywhere, unanchored", () => {
		const pattern = buildTextPattern("v2", "contains");
		expect(new RegExp(pattern).test("Draft (v2).md")).toBe(true);
		expect(new RegExp(pattern).test("Draft (v3).md")).toBe(false);
	});
});

describe("buildTextPattern on real file names (extension included)", () => {
	it("exact matches the name with or without its extension", () => {
		const pattern = new RegExp(buildTextPattern("Invoice", "exact"));
		expect(pattern.test("Invoice.md")).toBe(true);
		expect(pattern.test("Invoice.pdf")).toBe(true);
		expect(pattern.test("Invoice")).toBe(true);
		expect(pattern.test("Invoice 2.md")).toBe(false);
	});

	it("startsWith captures the rest of the name without the extension", () => {
		expect("Scroll 42.md".match(new RegExp(buildTextPattern("Scroll ", "startsWith")))?.[1]).toBe("42");
		expect("Scroll v1.2.md".match(new RegExp(buildTextPattern("Scroll ", "startsWith")))?.[1]).toBe("v1.2");
	});

	it("endsWith matches before the extension and captures the start", () => {
		const m = "Essay-draft.md".match(new RegExp(buildTextPattern("-draft", "endsWith")));
		expect(m?.[1]).toBe("Essay");
	});

	it("contains looks only at the name, not the extension (OPEN-11)", () => {
		const pattern = new RegExp(buildTextPattern("md", "contains"));
		expect(pattern.test("Invoice.md")).toBe(false);
		expect(pattern.test("Notes.pdf")).toBe(false);
		expect(pattern.test("cmd notes.md")).toBe(true);
		expect(pattern.test("md.md")).toBe(true);
		expect(pattern.test("Makefile-md")).toBe(true);
		const path = new RegExp(buildTextPattern("md", "contains", "path"));
		expect(path.test("Archive/Invoice.md")).toBe(false);
		expect(path.test("md files/Invoice.md")).toBe(true);
	});

	it("an empty base builds no pattern, so the card shows as incomplete", () => {
		expect(buildTextPattern("", "exact")).toBe("");
		expect(buildTagPattern("", "exact")).toBe("");
	});
});

describe("buildTextPattern for exclusion paths", () => {
	it("exact matches that file, or everything inside that folder", () => {
		const pattern = new RegExp(buildTextPattern("Archive", "exact", "path"));
		expect(pattern.test("Archive/x.md")).toBe(true);
		expect(pattern.test("Archive/sub/y.png")).toBe(true);
		expect(pattern.test("Archive.md")).toBe(true);
		expect(pattern.test("Archived/x.md")).toBe(false);
		expect(pattern.test("Notes/Archive/x.md")).toBe(false);
	});

	it("ignores a trailing slash on the folder", () => {
		expect(new RegExp(buildTextPattern("Archive/", "exact", "path")).test("Archive/x.md")).toBe(true);
	});
});

describe("buildTagPattern", () => {
	it("adds the leading # when the base was typed without one", () => {
		expect(new RegExp(buildTagPattern("meeting", "exact")).test("#meeting")).toBe(true);
		expect(new RegExp(buildTagPattern("course", "subtags")).test("#course/1dl042")).toBe(true);
	});

	it("exact matches only the tag itself", () => {
		const pattern = buildTagPattern("#resources/uu/course", "exact");
		expect(new RegExp(pattern).test("#resources/uu/course")).toBe(true);
		expect(new RegExp(pattern).test("#resources/uu/course/ds")).toBe(false);
	});

	it("subtags matches descendants at any depth, excluding the tag itself", () => {
		const pattern = buildTagPattern("#resources/uu/course", "subtags");
		expect(new RegExp(pattern).test("#resources/uu/course")).toBe(false);
		expect(new RegExp(pattern).test("#resources/uu/course/ds")).toBe(true);
		expect(new RegExp(pattern).test("#resources/uu/course/ds/week1")).toBe(true);
	});

	it("subtags captures the whole remaining path as group 1, slashes included", () => {
		const pattern = buildTagPattern("#resources/uu/course", "subtags");
		const m = "#resources/uu/course/ds/week1".match(new RegExp(pattern));
		expect(m?.[1]).toBe("ds/week1");
	});
});

describe("looksLikeRegex", () => {
	it("does not flag plain literal text, dots included", () => {
		expect(looksLikeRegex("Draft (v2).md")).toBe(false);
		expect(looksLikeRegex("Meeting notes.md")).toBe(false);
		expect(looksLikeRegex("#resources/uu/course")).toBe(false);
	});

	it("flags backslash escapes, character classes, alternation, and dot/group quantifiers", () => {
		expect(looksLikeRegex("Scroll (\\d+)")).toBe(true);
		expect(looksLikeRegex("[0-9]+")).toBe(true);
		expect(looksLikeRegex("foo|bar")).toBe(true);
		expect(looksLikeRegex("#areas/uu/course/.+")).toBe(true);
		expect(looksLikeRegex("(group)+")).toBe(true);
	});
});
