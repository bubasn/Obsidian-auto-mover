import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AutoMoverPlugin from "main";
import { createTestApp, emit, type FileCache } from "obsidian";
import { Rule } from "Models/Rule";
import { ExclusionRule } from "Models/ExclusionRule";
import { buildSettings } from "Settings/Settings";
import loggerUtil from "Utils/LoggerUtil";
import movingUtil from "Utils/MovingUtil";
import templaterUtil from "Utils/TemplaterUtil";
import timerUtil from "Utils/TimerUtil";
import { exists, makeTempVault, mkdirp, writeFile } from "./testUtils";

let vault: ReturnType<typeof makeTempVault>;
let caches: Map<string, FileCache>;
let plugin: AutoMoverPlugin;

function makePlugin(settings: Record<string, unknown>): AutoMoverPlugin {
	const app = createTestApp(vault.dir, caches);
	const p = new AutoMoverPlugin(app as never, { id: "auto-mover" } as never);
	p.settings = buildSettings({ schemaVersion: 3, ...settings });
	movingUtil.init(app as never);
	templaterUtil.init(app as never);
	loggerUtil.init(p);
	return p;
}

beforeEach(() => {
	vault = makeTempVault();
	caches = new Map();
	vi.spyOn(loggerUtil, "infoNotice").mockImplementation(() => {});
});

afterEach(() => {
	timerUtil.stopTimer();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vault.cleanup();
});

describe("automatic moving timer", () => {
	it("a settings change only re-arms the timer - it does not sweep immediately", async () => {
		vi.useFakeTimers();
		plugin = makePlugin({ automaticMoving: true, timer: 1000 });
		const sweep = vi.spyOn(plugin, "goThroughAllFiles").mockResolvedValue(undefined);

		// The timer text field fires this on every keystroke.
		plugin.scheduleAutomaticMoving();
		plugin.scheduleAutomaticMoving();
		plugin.scheduleAutomaticMoving();
		expect(sweep).not.toHaveBeenCalled();

		vi.advanceTimersByTime(1000);
		expect(sweep).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(1000);
		expect(sweep).toHaveBeenCalledTimes(2);
	});

	it("turning automatic moving off stops the pending timer", () => {
		vi.useFakeTimers();
		plugin = makePlugin({ automaticMoving: true, timer: 1000 });
		const sweep = vi.spyOn(plugin, "goThroughAllFiles").mockResolvedValue(undefined);
		plugin.scheduleAutomaticMoving();
		plugin.settings.automaticMoving = false;
		plugin.scheduleAutomaticMoving();
		vi.advanceTimersByTime(5000);
		expect(sweep).not.toHaveBeenCalled();
	});
});

describe("notes the metadata cache hasn't indexed yet", () => {
	it("are skipped, so tag exclusions can't be bypassed before the cache is ready", async () => {
		writeFile(vault.dir, "Invoice 1.md", "---\ntags: [archive]\n---\n");
		plugin = makePlugin({
			rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance")],
			exclusionRules: [new ExclusionRule({ matchType: "tag", tags: ["#archive"] })],
		});

		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Invoice 1.md")).toBe(true);

		caches.set("Invoice 1.md", { tags: [{ tag: "#archive" }] });
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Invoice 1.md")).toBe(true);

		caches.set("Invoice 1.md", {});
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Finance/Invoice 1.md")).toBe(true);
	});
});

describe("move notices", () => {
	it("name the folder the note actually landed in after a fuzzy match", async () => {
		mkdirp(vault.dir, "Courses/1DL042 - Programmering");
		writeFile(vault.dir, "note.md", "");
		caches.set("note.md", { tags: [{ tag: "#course/1dl042" }] });
		plugin = makePlugin({ rules: [new Rule({ matchType: "tag", tags: ["^#course/(.+)$"] }, "Courses/$1")] });

		await plugin.goThroughAllFiles();

		expect(exists(vault.dir, "Courses/1DL042 - Programmering/note.md")).toBe(true);
		expect(loggerUtil.infoNotice).toHaveBeenCalledWith('Moved 1 file to "Courses/1DL042 - Programmering".');
	});
});

describe("move on save", () => {
	async function loadPlugin(settings: Record<string, unknown>): Promise<{ app: ReturnType<typeof createTestApp>; p: AutoMoverPlugin }> {
		const app = createTestApp(vault.dir, caches);
		const p = new AutoMoverPlugin(app as never, { id: "auto-mover" } as never);
		p.loadData = async () => ({ schemaVersion: 3, moveOnOpen: false, moveOnSave: true, ...settings });
		await p.onload();
		return { app, p };
	}

	it("waits for the fresh metadata of a saved note, so a just-added excluded tag is respected", async () => {
		writeFile(vault.dir, "Invoice 1.md", "");
		caches.set("Invoice 1.md", {}); // the cache still has the note as it was before this save
		const { app } = await loadPlugin({
			rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance")],
			exclusionRules: [new ExclusionRule({ matchType: "tag", tags: ["^#archive$"] })],
		});
		const file = app.vault.getAbstractFileByPath("Invoice 1.md");

		// Obsidian fires "modify" right after the write, before re-indexing the note.
		await emit(app, "vault", "modify", file);
		expect(exists(vault.dir, "Invoice 1.md")).toBe(true);

		// ...and "changed" once the new cache (now with #archive) is available.
		caches.set("Invoice 1.md", { tags: [{ tag: "#archive" }] });
		await emit(app, "metadataCache", "changed", file);
		expect(exists(vault.dir, "Invoice 1.md")).toBe(true);
		expect(exists(vault.dir, "Finance/Invoice 1.md")).toBe(false);
	});

	it("moves a saved note once its metadata has been re-indexed", async () => {
		writeFile(vault.dir, "note.md", "");
		caches.set("note.md", { tags: [{ tag: "#work" }] });
		const { app } = await loadPlugin({ rules: [new Rule({ matchType: "tag", tags: ["^#work$"] }, "Work")] });
		await emit(app, "metadataCache", "changed", app.vault.getAbstractFileByPath("note.md"));
		expect(exists(vault.dir, "Work/note.md")).toBe(true);
	});

	it("still moves non-markdown files (no metadata cache) on modify", async () => {
		writeFile(vault.dir, "Invoice 1.pdf", "");
		const { app } = await loadPlugin({ rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance")] });
		await emit(app, "vault", "modify", app.vault.getAbstractFileByPath("Invoice 1.pdf"));
		expect(exists(vault.dir, "Finance/Invoice 1.pdf")).toBe(true);
	});
});

describe("hand-edited or partial data.json", () => {
	it("a rule with no pattern matches nothing, instead of every file in the vault", async () => {
		writeFile(vault.dir, "a.md", "");
		writeFile(vault.dir, "b.pdf", "");
		caches.set("a.md", {});
		plugin = makePlugin({ rules: [{ matchType: "fileName", folder: "Inbox" }] });
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "a.md")).toBe(true);
		expect(exists(vault.dir, "b.pdf")).toBe(true);
		expect(exists(vault.dir, "Inbox")).toBe(false);
	});

	it("rules missing tags/subRules don't abort the sweep for every other rule", async () => {
		writeFile(vault.dir, "Invoice 1.md", "");
		caches.set("Invoice 1.md", {});
		plugin = makePlugin({
			rules: [
				{ matchType: "tag", folder: "Tagged" },
				{ matchType: "fileName", pattern: "^Invoice", folder: "Finance" },
			],
		});
		await expect(plugin.goThroughAllFiles()).resolves.toBeUndefined();
		expect(exists(vault.dir, "Finance/Invoice 1.md")).toBe(true);
	});

	it("an old {regex} exclusion under schemaVersion 3 keeps its pattern instead of excluding everything", async () => {
		writeFile(vault.dir, "Templates/T.md", "");
		writeFile(vault.dir, "Invoice 1.md", "");
		caches.set("Templates/T.md", {});
		caches.set("Invoice 1.md", {});
		plugin = makePlugin({
			rules: [new Rule({ matchType: "fileName", pattern: "\\.md$" }, "Notes")],
			exclusionRules: [{ regex: "^Templates/" }],
		});
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Templates/T.md")).toBe(true);
		expect(exists(vault.dir, "Notes/Invoice 1.md")).toBe(true);
	});

	it("a null collapseSections falls back to the default", () => {
		const settings = buildSettings({ schemaVersion: 3, collapseSections: null, rules: [null] });
		expect(settings.collapseSections).toEqual({ tutorial: false });
		expect(settings.rules).toEqual([]);
	});
});

describe("simple builder rules end to end", () => {
	it("Starts with + subfolder routes 'Scroll 42.md' into Scrolls/42, not Scrolls/42.md", async () => {
		writeFile(vault.dir, "Scroll 42.md", "");
		caches.set("Scroll 42.md", {});
		plugin = makePlugin({
			rules: [{ matchType: "fileName", pattern: "^Scroll (.*)$", patternBuilder: { mode: "startsWith", base: "Scroll " }, folder: "Scrolls/$1", subRules: [] }],
		});
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Scrolls/42/Scroll 42.md")).toBe(true);
	});

	it("an exclusion built from a picked folder keeps notes in that folder", async () => {
		writeFile(vault.dir, "Archive/Invoice 1.md", "");
		caches.set("Archive/Invoice 1.md", {});
		plugin = makePlugin({
			rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance")],
			exclusionRules: [{ matchType: "fileName", pattern: "^Archive$", patternBuilder: { mode: "exact", base: "Archive" } }],
		});
		await plugin.goThroughAllFiles();
		expect(exists(vault.dir, "Archive/Invoice 1.md")).toBe(true);
	});
});

describe("unreadable data.json (OPEN-12)", () => {
	// Obsidian's loadData() returns null when data.json is missing, and undefined (after
	// logging "failed to read JSON") when the file isn't valid JSON.
	async function loadWith(loadData: () => Promise<unknown>) {
		const app = createTestApp(vault.dir, caches);
		const p = new AutoMoverPlugin(app as never, { id: "auto-mover" } as never);
		p.loadData = loadData;
		const saveData = vi.fn(async () => {});
		p.saveData = saveData;
		const warnNotice = vi.spyOn(loggerUtil, "warnNotice").mockImplementation(() => {});
		await p.onload();
		return { p, saveData, warnNotice };
	}

	it("falls back to the defaults with a notice, and doesn't overwrite the file", async () => {
		const { p, saveData, warnNotice } = await loadWith(async () => undefined);
		expect(p.settings).toEqual(buildSettings({}));
		expect(warnNotice).toHaveBeenCalledWith(expect.stringContaining("data.json"));
		await p.saveSettings();
		expect(saveData).not.toHaveBeenCalled();
	});

	it("also survives loadData throwing", async () => {
		const { p, saveData } = await loadWith(async () => {
			throw new SyntaxError("Unexpected token");
		});
		expect(p.settings.rules).toEqual([]);
		await p.saveSettings();
		expect(saveData).not.toHaveBeenCalled();
	});

	it("a missing data.json (first run) is not an error and saves normally", async () => {
		const { p, saveData, warnNotice } = await loadWith(async () => null);
		expect(warnNotice).not.toHaveBeenCalled();
		await p.saveSettings();
		expect(saveData).toHaveBeenCalledTimes(1);
	});
});

describe("rename trigger (OPEN-07)", () => {
	async function loadPlugin(settings: Record<string, unknown>) {
		const app = createTestApp(vault.dir, caches);
		// Like Obsidian, a move fires vault "rename" (without waiting for the handlers).
		const pending: Promise<unknown>[] = [];
		app.fileManager.renameFile = async (file, newPath) => {
			const oldPath = file.path;
			await app.vault.rename(file, newPath);
			pending.push(emit(app, "vault", "rename", file, oldPath));
		};
		const p = new AutoMoverPlugin(app as never, { id: "auto-mover" } as never);
		p.loadData = async () => ({
			schemaVersion: 3,
			rules: [new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance")],
			...settings,
		});
		await p.onload();
		return { app, p, settle: () => Promise.all(pending) };
	}

	it("moves a note renamed so a file-name rule now matches", async () => {
		writeFile(vault.dir, "Invoice 1.md", "");
		caches.set("Invoice 1.md", {});
		const { app, settle } = await loadPlugin({ moveOnOpen: true, moveOnSave: false });
		await emit(app, "vault", "rename", app.vault.getAbstractFileByPath("Invoice 1.md"), "Draft.md");
		await settle();
		expect(exists(vault.dir, "Finance/Invoice 1.md")).toBe(true);
	});

	it("does nothing when both move on open and move on save are off", async () => {
		writeFile(vault.dir, "Invoice 1.md", "");
		caches.set("Invoice 1.md", {});
		const { app } = await loadPlugin({ moveOnOpen: false, moveOnSave: false });
		await emit(app, "vault", "rename", app.vault.getAbstractFileByPath("Invoice 1.md"), "Draft.md");
		expect(exists(vault.dir, "Invoice 1.md")).toBe(true);
	});

	it("ignores the rename event of the plugin's own move, so it can't loop", async () => {
		writeFile(vault.dir, "Invoice 1.md", "");
		caches.set("Invoice 1.md", {});
		caches.set("Finance/Invoice 1.md", {});
		const { app, p, settle } = await loadPlugin({ moveOnOpen: false, moveOnSave: true });
		const attempts = vi.spyOn(p, "matchAndMoveFile");
		await emit(app, "vault", "rename", app.vault.getAbstractFileByPath("Invoice 1.md"), "Draft.md");
		await settle();
		await settle();
		expect(exists(vault.dir, "Finance/Invoice 1.md")).toBe(true);
		expect(attempts).toHaveBeenCalledTimes(1);
	});
});
