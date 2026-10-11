import { afterEach, beforeEach, describe, expect, it } from "vitest";
import folderResolverUtil from "Utils/FolderResolverUtil";
import { createTestApp } from "obsidian";
import { makeTempVault, mkdirp } from "./testUtils";

let vault: ReturnType<typeof makeTempVault>;

beforeEach(() => {
	vault = makeTempVault();
	folderResolverUtil.init(createTestApp(vault.dir));
});

afterEach(() => {
	vault.cleanup();
});

describe("FolderResolverUtil.resolve", () => {
	it("uses the exact path when it already exists", () => {
		mkdirp(vault.dir, "Areas/1DL042");
		const result = folderResolverUtil.resolve("Areas/1DL042", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result).toEqual({ path: "Areas/1DL042", matchType: "exact" });
	});

	it("fuzzy-matches into an existing sibling folder (startsWith)", () => {
		mkdirp(vault.dir, "Areas/1DL042 - Programmering");
		const result = folderResolverUtil.resolve("Areas/1DL042", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result).toEqual({ path: "Areas/1DL042 - Programmering", matchType: "fuzzy" });
	});

	it("respects the boundary after the prefix - does not match 1DL0421 for code 1DL042", () => {
		mkdirp(vault.dir, "Areas/1DL0421 - Other Course");
		const result = folderResolverUtil.resolve("Areas/1DL042", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result.matchType).toBe("created");
		expect(result.path).toBe("Areas/1DL042");
	});

	it("creates the literal path when there is no match at all", () => {
		mkdirp(vault.dir, "Areas");
		const result = folderResolverUtil.resolve("Areas/1DL999", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result).toEqual({ path: "Areas/1DL999", matchType: "created" });
	});

	it("fails safe (ambiguous) when multiple sibling folders match", () => {
		mkdirp(vault.dir, "Areas/1DL999 - Course A");
		mkdirp(vault.dir, "Areas/1DL999 - Course B");
		const result = folderResolverUtil.resolve("Areas/1DL999", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result.matchType).toBe("ambiguous");
		expect(result.candidates).toHaveLength(2);
		expect(result.candidates).toEqual(
			expect.arrayContaining(["Areas/1DL999 - Course A", "Areas/1DL999 - Course B"]),
		);
	});

	it("does nothing fuzzy when fuzzy matching is disabled, even if a sibling would match", () => {
		mkdirp(vault.dir, "Areas/1DL042 - Programmering");
		const result = folderResolverUtil.resolve("Areas/1DL042", { fuzzyEnabled: false, matchStrategy: "startsWith" });
		expect(result).toEqual({ path: "Areas/1DL042", matchType: "created" });
	});

	it("supports the exact match strategy for case-insensitive sibling matching", () => {
		mkdirp(vault.dir, "Areas/1dl042");
		const result = folderResolverUtil.resolve("Areas/1DL042", { fuzzyEnabled: true, matchStrategy: "exact" });
		expect(result).toEqual({ path: "Areas/1dl042", matchType: "fuzzy" });
	});

	it("supports the endsWith strategy with a boundary before the suffix", () => {
		mkdirp(vault.dir, "Areas/Programmering - 1DL042");
		mkdirp(vault.dir, "Areas/Extra1DL042");
		const result = folderResolverUtil.resolve("Areas/1DL042", { fuzzyEnabled: true, matchStrategy: "endsWith" });
		expect(result).toEqual({ path: "Areas/Programmering - 1DL042", matchType: "fuzzy" });
	});

	it("supports the contains strategy bounded on both sides", () => {
		mkdirp(vault.dir, "Areas/Course (1DL042) Archive");
		mkdirp(vault.dir, "Areas/Course1DL0429Archive");
		const result = folderResolverUtil.resolve("Areas/1DL042", { fuzzyEnabled: true, matchStrategy: "contains" });
		expect(result).toEqual({ path: "Areas/Course (1DL042) Archive", matchType: "fuzzy" });
	});
});

describe("FolderResolverUtil.resolve - nested and case-insensitive segments", () => {
	it("fuzzy-matches a missing intermediate segment (sub-rule under a captured code)", () => {
		mkdirp(vault.dir, "Projects/UU/1DL042 - Programmering");
		const result = folderResolverUtil.resolve("Projects/UU/1dl042/important", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result).toEqual({ path: "Projects/UU/1DL042 - Programmering/important", matchType: "created" });
	});

	it("reports fuzzy when every segment resolves to an existing folder", () => {
		mkdirp(vault.dir, "Projects/UU/1DL042 - Programmering/important");
		const result = folderResolverUtil.resolve("Projects/UU/1dl042/important", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result).toEqual({ path: "Projects/UU/1DL042 - Programmering/important", matchType: "fuzzy" });
	});

	it("is ambiguous when an intermediate segment has several candidates", () => {
		mkdirp(vault.dir, "Projects/1DL999 - A");
		mkdirp(vault.dir, "Projects/1DL999 - B");
		const result = folderResolverUtil.resolve("Projects/1dl999/important", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result.matchType).toBe("ambiguous");
	});

	it("prefers a differently-cased same-name sibling over prefix matches instead of calling it ambiguous", () => {
		mkdirp(vault.dir, "Areas/1dl042");
		mkdirp(vault.dir, "Areas/1DL042 - Programmering");
		const result = folderResolverUtil.resolve("Areas/1DL042", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result).toEqual({ path: "Areas/1dl042", matchType: "fuzzy" });
	});
});

describe("FolderResolverUtil.resolve - unicode names", () => {
	it("treats non-ASCII letters as part of a word, so 'Gr' does not fuzzy-match 'Grönsaker'", () => {
		mkdirp(vault.dir, "Kurser/Grönsaker");
		const result = folderResolverUtil.resolve("Kurser/Gr", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result).toEqual({ path: "Kurser/Gr", matchType: "created" });
	});

	it("still matches a unicode code followed by a real separator, case-insensitively", () => {
		mkdirp(vault.dir, "Kurser/Hälsa – Grundkurs 🍎");
		const result = folderResolverUtil.resolve("Kurser/HÄLSA", { fuzzyEnabled: true, matchStrategy: "startsWith" });
		expect(result).toEqual({ path: "Kurser/Hälsa – Grundkurs 🍎", matchType: "fuzzy" });
	});

	it("matches a decomposed (NFD, macOS-style) folder name against a composed tag (OPEN-09)", () => {
		const nfd = "Ha\u0308lsa – Grundkurs";
		mkdirp(vault.dir, `Kurser/${nfd}`);
		mkdirp(vault.dir, "Ämnen/O\u0308vrigt");
		expect(folderResolverUtil.resolve("Kurser/hälsa", { fuzzyEnabled: true, matchStrategy: "startsWith" })).toEqual({
			path: `Kurser/${nfd}`,
			matchType: "fuzzy",
		});
		expect(folderResolverUtil.resolve("Ämnen/Övrigt", { fuzzyEnabled: true, matchStrategy: "exact" }).path).toBe("Ämnen/O\u0308vrigt");
	});
});
