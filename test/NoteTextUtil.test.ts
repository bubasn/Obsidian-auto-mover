import { describe, expect, it } from "vitest";
import { parseYaml } from "obsidian";
import { contextFromNoteText, extractFrontmatterTags, extractInlineTags, splitFrontmatter } from "Utils/NoteTextUtil";

const file = { name: "Lecture 1.md", path: "Inbox/Lecture 1.md" };

describe("splitFrontmatter", () => {
	it("splits a leading --- block off the body", () => {
		expect(splitFrontmatter("---\nProject: X\n---\nBody")).toEqual({ yaml: "Project: X", body: "Body" });
	});

	it("reads an empty block, and no block", () => {
		expect(splitFrontmatter("---\n---\nBody")).toEqual({ yaml: "", body: "Body" });
		expect(splitFrontmatter("Body\n---\nnot: frontmatter\n---")).toEqual({ yaml: null, body: "Body\n---\nnot: frontmatter\n---" });
	});

	it("treats an unclosed block as body text", () => {
		expect(splitFrontmatter("---\nProject: X").yaml).toBeNull();
	});
});

describe("extractInlineTags", () => {
	it("finds tags at line start and after whitespace, nested and unicode included", () => {
		expect(extractInlineTags("#course/1DL042 notes #viktigt\n(#not) a#nope #grön/sak")).toEqual(["#course/1DL042", "#viktigt", "#grön/sak"]);
	});

	it("skips headings, number-only tags and trailing slashes", () => {
		expect(extractInlineTags("# Heading\n#123 #2024/x #half/")).toEqual(["#2024/x", "#half"]);
	});

	it("skips code blocks, inline code and comments", () => {
		const body = "```\n#incode\n```\n`#inline` %% #comment %% <!-- #html --> #real";
		expect(extractInlineTags(body)).toEqual(["#real"]);
	});

	it("doesn't drop the rest of the note after an unclosed code fence's tags", () => {
		expect(extractInlineTags("#before\n```\n#inside")).toEqual(["#before"]);
	});
});

describe("extractFrontmatterTags", () => {
	it("reads lists and strings, with or without #", () => {
		expect(extractFrontmatterTags({ tags: ["course/1DL042", "#important"] })).toEqual(["#course/1DL042", "#important"]);
		expect(extractFrontmatterTags({ tags: "a, b c" })).toEqual(["#a", "#b", "#c"]);
		expect(extractFrontmatterTags({ tag: "single" })).toEqual(["#single"]);
		expect(extractFrontmatterTags(undefined)).toEqual([]);
	});
});

describe("contextFromNoteText", () => {
	it("combines frontmatter and inline tags without duplicates", () => {
		const ctx = contextFromNoteText(file, "---\ntags: [course/1DL042]\nProject: Web\n---\n#course/1DL042 #important", parseYaml);
		expect(ctx).toEqual({
			fileName: "Lecture 1.md",
			filePath: "Inbox/Lecture 1.md",
			tags: ["#course/1DL042", "#important"],
			frontmatter: { tags: ["course/1DL042"], Project: "Web" },
		});
	});

	it("falls back to the cached frontmatter while the YAML is half-typed", () => {
		const ctx = contextFromNoteText(file, "---\nProject Web\n---\nbody", parseYaml, { Project: "Cached" });
		expect(ctx.frontmatter).toEqual({ Project: "Cached" });
	});
});
