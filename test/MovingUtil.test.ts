import { afterEach, beforeEach, describe, expect, it } from "vitest";
import movingUtil from "Utils/MovingUtil";
import templaterUtil from "Utils/TemplaterUtil";
import { createTestApp, TFile } from "obsidian";
import { exists, makeTempVault, mkdirp, readFile, writeFile } from "./testUtils";

let vault: ReturnType<typeof makeTempVault>;

function getFile(base: string, relPath: string): TFile {
	return new TFile(relPath);
}

beforeEach(() => {
	vault = makeTempVault();
});

afterEach(() => {
	vault.cleanup();
});

describe("MovingUtil.moveFile", () => {
	it("moves into an exact-match destination folder", async () => {
		mkdirp(vault.dir, "Areas/1DL042");
		writeFile(vault.dir, "note.md", "hello");
		movingUtil.init(createTestApp(vault.dir));
		templaterUtil.init(createTestApp(vault.dir));

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL042", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
		});

		expect(outcome).toBe("moved");
		expect(exists(vault.dir, "Areas/1DL042/note.md")).toBe(true);
	});

	it("fuzzy-matches into an existing sibling folder instead of creating a bare one", async () => {
		mkdirp(vault.dir, "Areas/1DL042 - Programmering");
		writeFile(vault.dir, "note.md", "hello");
		movingUtil.init(createTestApp(vault.dir));

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL042", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
		});

		expect(outcome).toBe("moved");
		expect(exists(vault.dir, "Areas/1DL042 - Programmering/note.md")).toBe(true);
		expect(exists(vault.dir, "Areas/1DL042")).toBe(false);
	});

	it("creates the literal folder when there is no existing match", async () => {
		mkdirp(vault.dir, "Areas");
		writeFile(vault.dir, "note.md", "hello");
		movingUtil.init(createTestApp(vault.dir));

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL999", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
		});

		expect(outcome).toBe("moved");
		expect(exists(vault.dir, "Areas/1DL999/note.md")).toBe(true);
	});

	it("fails safe on an ambiguous fuzzy match: skips the move and leaves the file in place", async () => {
		mkdirp(vault.dir, "Areas/1DL999 - Course A");
		mkdirp(vault.dir, "Areas/1DL999 - Course B");
		writeFile(vault.dir, "note.md", "hello");
		movingUtil.init(createTestApp(vault.dir));

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL999", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
		});

		expect(outcome).toBe("ambiguous");
		expect(exists(vault.dir, "note.md")).toBe(true);
		expect(exists(vault.dir, "Areas/1DL999 - Course A/note.md")).toBe(false);
		expect(exists(vault.dir, "Areas/1DL999 - Course B/note.md")).toBe(false);
	});

	it("reports duplicate and does not overwrite when the destination file already exists", async () => {
		mkdirp(vault.dir, "Areas/1DL042");
		writeFile(vault.dir, "note.md", "source content");
		writeFile(vault.dir, "Areas/1DL042/note.md", "existing content");
		movingUtil.init(createTestApp(vault.dir));

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL042", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
		});

		expect(outcome).toBe("duplicate");
		expect(readFile(vault.dir, "Areas/1DL042/note.md")).toBe("existing content");
		expect(exists(vault.dir, "note.md")).toBe(true);
	});

	it("is a no-op when the file is already at the destination", async () => {
		mkdirp(vault.dir, "Areas/1DL042");
		writeFile(vault.dir, "Areas/1DL042/note.md", "hello");
		movingUtil.init(createTestApp(vault.dir));

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "Areas/1DL042/note.md"), "Areas/1DL042", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
		});

		expect(outcome).toBe("no_op");
	});

	it("creates a folder note from a template via the Templater API when a new folder is created", async () => {
		mkdirp(vault.dir, "Areas");
		writeFile(vault.dir, "note.md", "hello");
		writeFile(vault.dir, "Templates/Course.md", "# <% tp.file.title %>\nCode: ");
		let capturedArgs: unknown[] | null = null;
		const fakeTemplater = {
			templater: {
				create_new_note_from_template: async (...args: unknown[]) => {
					capturedArgs = args;
					return undefined;
				},
			},
		};
		const app = createTestApp(vault.dir, new Map(), { "templater-obsidian": fakeTemplater });
		movingUtil.init(app);
		templaterUtil.init(app);

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL999", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
			templatePath: "Templates/Course.md",
		});

		expect(outcome).toBe("moved");
		expect(capturedArgs).not.toBeNull();
		expect(capturedArgs![2]).toBe("1DL999"); // filename passed to Templater, without extension
	});

	it("falls back to a plain copy of the template when Templater isn't installed", async () => {
		mkdirp(vault.dir, "Areas");
		writeFile(vault.dir, "note.md", "hello");
		writeFile(vault.dir, "Templates/Course.md", "# Course template\n");
		const app = createTestApp(vault.dir); // no templater-obsidian registered
		movingUtil.init(app);
		templaterUtil.init(app);

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL999", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
			templatePath: "Templates/Course.md",
		});

		expect(outcome).toBe("moved");
		expect(exists(vault.dir, "Areas/1DL999/1DL999.md")).toBe(true);
		expect(readFile(vault.dir, "Areas/1DL999/1DL999.md")).toBe("# Course template\n");
	});

	it("still moves the file even if the configured template path doesn't exist", async () => {
		mkdirp(vault.dir, "Areas");
		writeFile(vault.dir, "note.md", "hello");
		const app = createTestApp(vault.dir);
		movingUtil.init(app);
		templaterUtil.init(app);

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL999", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
			templatePath: "Templates/Missing.md",
		});

		expect(outcome).toBe("moved");
		expect(exists(vault.dir, "Areas/1DL999/note.md")).toBe(true);
		expect(exists(vault.dir, "Areas/1DL999/1DL999.md")).toBe(false);
	});

	it("skips the move and creates nothing when the destination is missing and autoCreateFolders is false", async () => {
		mkdirp(vault.dir, "Areas");
		writeFile(vault.dir, "note.md", "hello");
		movingUtil.init(createTestApp(vault.dir));

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL999", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
			autoCreateFolders: false,
		});

		expect(outcome).toBe("folder_missing");
		expect(exists(vault.dir, "note.md")).toBe(true);
		expect(exists(vault.dir, "Areas/1DL999")).toBe(false);
	});

	it("still moves into an already-existing destination even when autoCreateFolders is false", async () => {
		mkdirp(vault.dir, "Areas/1DL042");
		writeFile(vault.dir, "note.md", "hello");
		movingUtil.init(createTestApp(vault.dir));

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL042", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
			autoCreateFolders: false,
		});

		expect(outcome).toBe("moved");
		expect(exists(vault.dir, "Areas/1DL042/note.md")).toBe(true);
	});

	it("does not create a folder note when the destination already existed (fuzzy or exact match)", async () => {
		mkdirp(vault.dir, "Areas/1DL042 - Programmering");
		writeFile(vault.dir, "note.md", "hello");
		writeFile(vault.dir, "Templates/Course.md", "template");
		const app = createTestApp(vault.dir);
		movingUtil.init(app);
		templaterUtil.init(app);

		await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/1DL042", {
			fuzzyMatching: true,
			matchStrategy: "startsWith",
			templatePath: "Templates/Course.md",
		});

		expect(exists(vault.dir, "Areas/1DL042 - Programmering/1DL042 - Programmering.md")).toBe(false);
	});
});
