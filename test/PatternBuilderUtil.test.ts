import { describe, expect, it } from "vitest";
import { buildTagPattern, buildTextPattern, looksLikeRegex } from "Utils/PatternBuilderUtil";

describe("buildTextPattern", () => {
	it("exact matches the whole string, anchored", () => {
		const pattern = buildTextPattern("Meeting notes.md", "exact");
		expect(new RegExp(pattern).test("Meeting notes.md")).toBe(true);
		expect(new RegExp(pattern).test("Meeting notes.md.bak")).toBe(false);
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

describe("buildTagPattern", () => {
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
