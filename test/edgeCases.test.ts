/** Plugin-level edge cases: real AutoMoverPlugin + real files in a temp vault, Obsidian stubbed by the shim. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AutoMoverPlugin from "main";
import { createTestApp, emit, type FileCache } from "obsidian";
import { Rule } from "Models/Rule";
import { ExclusionRule } from "Models/ExclusionRule";
import loggerUtil from "Utils/LoggerUtil";
import timerUtil from "Utils/TimerUtil";
import { exists, makeTempVault, mkdirp, readFile, writeFile } from "./testUtils";

let vault: ReturnType<typeof makeTempVault>;
let caches: Map<string, FileCache>;
let notices: string[];

async function load(settings: Record<string, unknown>) {
	const app = createTestApp(vault.dir, caches);
	const plugin = new AutoMoverPlugin(app as never, { id: "auto-mover" } as never);
	plugin.loadData = async () => ({ schemaVersion: 3, moveOnOpen: true, moveOnSave: false, ...settings });
	await plugin.onload();
	return { app, plugin };
}

/** A markdown note the metadata cache has indexed (with these tags/frontmatter). */
function note(relPath: string, cache: FileCache = {}, content = ""): void {
	writeFile(vault.dir, relPath, content);
	caches.set(relPath, cache);
}

beforeEach(() => {
	vault = makeTempVault();
	caches = new Map();
	notices = [];
	vi.spyOn(loggerUtil, "infoNotice").mockImplementation((message: string) => void notices.push(message));
	vi.spyOn(loggerUtil, "warnNotice").mockImplementation((message: string) => void notices.push(message));
	vi.spyOn(loggerUtil, "info").mockImplementation(() => {});
	vi.spyOn(loggerUtil, "warn").mockImplementation(() => {});
	vi.spyOn(loggerUtil, "error").mockImplementation(() => {});
});

afterEach(() => {
	timerUtil.stopTimer();
	vi.restoreAllMocks();
	vault.cleanup();
});

describe("name collisions", () => {
	it("never overwrites: the second same-named note is skipped as a duplicate", async () => {
		note("a/Invoice.md", {}, "first");
		note("b/Invoice.md", {}, "second");
		const { plugin } = await load({ notifyOnSkip: true, rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance")] });
		await plugin.goThroughAllFiles();
		expect(readFile(vault.dir, "Finance/Invoice.md")).toBe("first");
		expect(readFile(vault.dir, "b/Invoice.md")).toBe("second");
		expect(notices.at(-1)).toBe('Moved 1 file to "Finance".\n1 file not moved - duplicate name.');
	});
});

describe("stability", () => {
	it("a second sweep moves nothing (no loops between rules)", async () => {
		note("Invoice 1.md", { tags: [{ tag: "#work" }] });
		const { plugin } = await load({
			rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance"), new Rule({ matchType: "tag", tags: ["^#work$"] }, "Work")],
		});
		await plugin.goThroughAllFiles();
		caches.set("Finance/Invoice 1.md", { tags: [{ tag: "#work" }] });
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Finance/Invoice 1.md")).toBe(true);
		expect(notices.at(-1)).toBe("No files needed to be moved.");
	});

	it("a note already in a fuzzy-matched destination stays put", async () => {
		mkdirp(vault.dir, "Courses/1DL042 - Programmering");
		note("Courses/1DL042 - Programmering/n.md", { tags: [{ tag: "#course/1dl042" }] });
		const { plugin } = await load({ rules: [new Rule({ matchType: "tag", tags: ["^#course/(.+)$"] }, "Courses/$1")] });
		const result = await plugin.matchAndMoveFile(plugin.app.vault.getAbstractFileByPath("Courses/1DL042 - Programmering/n.md") as never);
		expect(result?.outcome).toBe("no_op");
	});

	it("notes moved into an excluded folder are left alone afterwards", async () => {
		note("Old.md", { tags: [{ tag: "#archive" }] });
		const { plugin } = await load({
			rules: [new Rule({ matchType: "tag", tags: ["^#archive$"] }, "Archive"), new Rule({ matchType: "fileName", pattern: "." }, "Elsewhere")],
			exclusionRules: [new ExclusionRule({ matchType: "fileName", pattern: "^Archive/" })],
		});
		await plugin.goThroughAllFiles();
		caches.set("Archive/Old.md", { tags: [{ tag: "#archive" }] });
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Archive/Old.md")).toBe(true);
	});
});

describe("non-markdown files", () => {
	it("attachments and canvas files are moved by file-name rules (no metadata needed)", async () => {
		writeFile(vault.dir, "Invoice scan.pdf", "");
		writeFile(vault.dir, "Invoice board.canvas", "{}");
		const { plugin } = await load({ rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance")] });
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Finance/Invoice scan.pdf")).toBe(true);
		expect(exists(vault.dir, "Finance/Invoice board.canvas")).toBe(true);
	});

	it("tag rules never match a file without tags", async () => {
		writeFile(vault.dir, "pic.png", "");
		const { plugin } = await load({ rules: [new Rule({ matchType: "tag", tags: [".*"] }, "Tagged")] });
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "pic.png")).toBe(true);
	});
});

describe("triggers", () => {
	it("rapid repeated file-open events move the note once and report it once", async () => {
		note("Invoice 1.md");
		const { app } = await load({ rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance")] });
		const file = app.vault.getAbstractFileByPath("Invoice 1.md");
		await Promise.all([emit(app, "workspace", "file-open", file), emit(app, "workspace", "file-open", file), emit(app, "workspace", "file-open", file)]);
		expect(exists(vault.dir, "Finance/Invoice 1.md")).toBe(true);
		expect(notices).toEqual(['Moved "Invoice 1.md" to "Finance".']);
	});

	it("move on open off: opening does nothing", async () => {
		note("Invoice 1.md");
		const { app } = await load({ moveOnOpen: false, rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance")] });
		await emit(app, "workspace", "file-open", app.vault.getAbstractFileByPath("Invoice 1.md"));
		expect(exists(vault.dir, "Invoice 1.md")).toBe(true);
	});

	it("file-open with no file (closing the last tab) is ignored", async () => {
		const { app } = await load({ rules: [] });
		await expect(emit(app, "workspace", "file-open", null)).resolves.toBeUndefined();
	});

	it("excluded notes are not moved by any trigger", async () => {
		note("Templates/Invoice template.md");
		const { app, plugin } = await load({
			moveOnSave: true,
			rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance")],
			exclusionRules: [new ExclusionRule({ matchType: "fileName", pattern: "^Templates/" })],
		});
		const file = app.vault.getAbstractFileByPath("Templates/Invoice template.md");
		await emit(app, "workspace", "file-open", file);
		await emit(app, "metadataCache", "changed", file);
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Templates/Invoice template.md")).toBe(true);
	});
});

describe("move notices", () => {
	it("summarise moves to several destinations, one line each", async () => {
		note("Invoice 1.md");
		note("Invoice 2.md");
		note("Meeting.md", { tags: [{ tag: "#meeting" }] });
		const { plugin } = await load({
			rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance"), new Rule({ matchType: "tag", tags: ["^#meeting$"] }, "Meetings")],
		});
		await plugin.goThroughAllFiles();
		expect(notices.at(-1)).toBe('Moved 3 files:\n2 to "Finance"\n1 to "Meetings"');
	});

	it("skips are only reported when 'notify on skip' is on", async () => {
		note("Invoice 1.md");
		const { plugin } = await load({ autoCreateFolders: false, rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Missing")] });
		await plugin.goThroughAllFiles();
		expect(notices.at(-1)).toBe("No files needed to be moved.");
		plugin.settings.notifyOnSkip = true;
		await plugin.goThroughAllFiles();
		expect(notices.at(-1)).toBe("No files needed to be moved.\n1 file skipped - destination folder missing.");
	});
});

describe("folder-note templates", () => {
	it("nested new folders get one folder note, in the deepest folder only", async () => {
		note("n.md", { tags: [{ tag: "#course/1dl777" }] });
		writeFile(vault.dir, "Templates/Course.md", "# Course");
		const { plugin } = await load({
			rules: [new Rule({ matchType: "tag", tags: ["^#course/(.+)$"] }, "Areas/Courses/$1", [], undefined, "Templates/Course.md")],
		});
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Areas/Courses/1dl777/1dl777.md")).toBe(true);
		expect(exists(vault.dir, "Areas/Courses/Courses.md")).toBe(false);
		expect(exists(vault.dir, "Areas/Courses/1dl777/n.md")).toBe(true);
	});
});

describe("unload", () => {
	it("stops the sweep timer", async () => {
		vi.useFakeTimers();
		const { plugin } = await load({ automaticMoving: true, timer: 1000 });
		const sweep = vi.spyOn(plugin, "goThroughAllFiles").mockResolvedValue(undefined);
		await plugin.onunload();
		vi.advanceTimersByTime(5000);
		expect(sweep).not.toHaveBeenCalled();
		vi.useRealTimers();
	});
});
