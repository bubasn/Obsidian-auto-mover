import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import loggerUtil from "Utils/LoggerUtil";
import * as fs from "node:fs";
import * as path from "node:path";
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

	it("runs concurrent moves one at a time (no double folder note, no re-rename of an already-moved file)", async () => {
		writeFile(vault.dir, "a.md", "a");
		writeFile(vault.dir, "b.md", "b");
		writeFile(vault.dir, "Templates/Course.md", "template");
		const app = createTestApp(vault.dir);
		// Make folder/file creation genuinely async (like Obsidian's adapter) and strict
		// about existing paths, so a check-then-act race actually shows up.
		const tick = () => new Promise((r) => setTimeout(r, 5));
		app.vault.createFolder = async (rel: string) => {
			await tick();
			fs.mkdirSync(path.join(vault.dir, rel));
			return null as never;
		};
		app.vault.create = async (rel: string, data: string) => {
			await tick();
			fs.writeFileSync(path.join(vault.dir, rel), data, { flag: "wx" });
			return new TFile(rel);
		};
		movingUtil.init(app);
		templaterUtil.init(app);
		const errorNotice = vi.spyOn(loggerUtil, "errorNotice").mockImplementation(() => {});
		vi.spyOn(loggerUtil, "warnNotice").mockImplementation(() => {});

		const a = getFile(vault.dir, "a.md");
		const opts = { fuzzyMatching: true, matchStrategy: "startsWith" as const, templatePath: "Templates/Course.md" };
		const outcomes = await Promise.all([
			movingUtil.moveFile(a, "Courses/New", opts),
			movingUtil.moveFile(a, "Courses/New", opts),
			movingUtil.moveFile(getFile(vault.dir, "b.md"), "Courses/New", opts),
		]);

		expect(outcomes).toEqual(["moved", "no_op", "moved"]);
		expect(errorNotice).not.toHaveBeenCalled();
		expect(exists(vault.dir, "Courses/New/New.md")).toBe(true);
		expect(exists(vault.dir, "Courses/New/a.md")).toBe(true);
		expect(exists(vault.dir, "Courses/New/b.md")).toBe(true);
		vi.restoreAllMocks();
	});

	it("moves a note named like the new folder instead of colliding with its own folder note", async () => {
		mkdirp(vault.dir, "Areas");
		writeFile(vault.dir, "1DL777.md", "my course note");
		writeFile(vault.dir, "Templates/Course.md", "template");
		const app = createTestApp(vault.dir);
		movingUtil.init(app);
		templaterUtil.init(app);
		vi.spyOn(loggerUtil, "warnNotice").mockImplementation(() => {});

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "1DL777.md"), "Areas/1DL777", {
			fuzzyMatching: true,
			templatePath: "Templates/Course.md",
		});

		expect(outcome).toBe("moved");
		expect(readFile(vault.dir, "Areas/1DL777/1DL777.md")).toBe("my course note");
		expect(exists(vault.dir, "1DL777.md")).toBe(false);
	});

	it("treats a note that differs from the new folder only in letter case as its folder note too", async () => {
		writeFile(vault.dir, "C400.md", "mine");
		writeFile(vault.dir, "Templates/Course.md", "template");
		const app = createTestApp(vault.dir);
		movingUtil.init(app);
		templaterUtil.init(app);
		vi.spyOn(loggerUtil, "warnNotice").mockImplementation(() => {});

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "C400.md"), "Areas/c400", { templatePath: "Templates/Course.md" });

		expect(outcome).toBe("moved");
		expect(fs.readdirSync(path.join(vault.dir, "Areas/c400"))).toEqual(["C400.md"]);
	});
});

describe("MovingUtil.moveFile, pass 3", () => {
	it("treats a same-name file that differs only in letter case as a duplicate (macOS/Windows, OPEN-02)", async () => {
		writeFile(vault.dir, "note.md", "source");
		writeFile(vault.dir, "Areas/Note.md", "existing");
		movingUtil.init(createTestApp(vault.dir));

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas");

		expect(outcome).toBe("duplicate");
		expect(exists(vault.dir, "note.md")).toBe(true);
		expect(readFile(vault.dir, "Areas/Note.md")).toBe("existing");
	});

	it("stays quiet for a note already in one of several ambiguous candidates (OPEN-06)", async () => {
		mkdirp(vault.dir, "Areas/1DL999 - Course B");
		writeFile(vault.dir, "Areas/1DL999 - Course A/note.md", "a");
		writeFile(vault.dir, "Areas/1DL999 - Course A/important/deep.md", "b");
		movingUtil.init(createTestApp(vault.dir));
		const warn = vi.spyOn(loggerUtil, "warn").mockImplementation(() => {});
		const warnNotice = vi.spyOn(loggerUtil, "warnNotice").mockImplementation(() => {});
		const opts = { fuzzyMatching: true, matchStrategy: "startsWith" as const, notifyOnSkip: true };

		expect(await movingUtil.moveFile(getFile(vault.dir, "Areas/1DL999 - Course A/note.md"), "Areas/1DL999", opts)).toBe("no_op");
		expect(await movingUtil.moveFile(getFile(vault.dir, "Areas/1DL999 - Course A/important/deep.md"), "Areas/1DL999/important", opts)).toBe("no_op");
		expect(warn).not.toHaveBeenCalled();
		expect(warnNotice).not.toHaveBeenCalled();

		// A note outside both candidates is still ambiguous.
		writeFile(vault.dir, "loose.md", "c");
		expect(await movingUtil.moveFile(getFile(vault.dir, "loose.md"), "Areas/1DL999", opts)).toBe("ambiguous");
		vi.restoreAllMocks();
	});

	it("doesn't report a folder note Templater didn't create as created (OPEN-05)", async () => {
		mkdirp(vault.dir, "Areas/New");
		writeFile(vault.dir, "Templates/Course.md", "template");
		const fakeTemplater = { templater: { create_new_note_from_template: async () => undefined } };
		const app = createTestApp(vault.dir, new Map(), { "templater-obsidian": fakeTemplater });
		templaterUtil.init(app);
		const warn = vi.spyOn(loggerUtil, "warn").mockImplementation(() => {});
		const debug = vi.spyOn(loggerUtil, "debug").mockImplementation(() => {});

		expect(await templaterUtil.createFolderNote("Areas/New", "Templates/Course.md")).toBeFalsy();
		expect(debug).not.toHaveBeenCalledWith(expect.stringContaining("Created folder note"));
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("Templater didn't create"));
		vi.restoreAllMocks();
	});

	it("shows the 'Templater isn't installed' notice once per session, not once per folder note (OPEN-13)", async () => {
		writeFile(vault.dir, "Templates/Course.md", "template");
		mkdirp(vault.dir, "A");
		mkdirp(vault.dir, "B");
		const app = createTestApp(vault.dir);
		templaterUtil.init(app);
		const warnNotice = vi.spyOn(loggerUtil, "warnNotice").mockImplementation(() => {});
		vi.spyOn(loggerUtil, "warn").mockImplementation(() => {});

		expect(await templaterUtil.createFolderNote("A", "Templates/Course.md")).toBeTruthy();
		expect(await templaterUtil.createFolderNote("B", "Templates/Course.md")).toBeTruthy();
		expect(exists(vault.dir, "B/B.md")).toBe(true);
		expect(warnNotice).toHaveBeenCalledTimes(1);
		vi.restoreAllMocks();
	});

	it("removes only the folders and folder note this move created when the move itself fails (OPEN-10)", async () => {
		writeFile(vault.dir, "note.md", "mine");
		writeFile(vault.dir, "Areas/keep.md", "existing");
		writeFile(vault.dir, "Templates/Course.md", "template");
		const app = createTestApp(vault.dir);
		app.fileManager.renameFile = async () => {
			throw new Error("disk full");
		};
		movingUtil.init(app);
		templaterUtil.init(app);
		vi.spyOn(loggerUtil, "warnNotice").mockImplementation(() => {});
		vi.spyOn(loggerUtil, "error").mockImplementation(() => {});

		const outcome = await movingUtil.moveFile(getFile(vault.dir, "note.md"), "Areas/New/Sub", { templatePath: "Templates/Course.md" });

		expect(outcome).toBe("error");
		expect(exists(vault.dir, "note.md")).toBe(true);
		expect(exists(vault.dir, "Areas/New")).toBe(false);
		expect(fs.readdirSync(path.join(vault.dir, "Areas"))).toEqual(["keep.md"]);
		vi.restoreAllMocks();
	});
});

