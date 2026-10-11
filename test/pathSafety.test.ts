import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import loggerUtil from "Utils/LoggerUtil";
import movingUtil from "Utils/MovingUtil";
import templaterUtil from "Utils/TemplaterUtil";
import { normalizeFolderPath } from "Utils/FolderResolverUtil";
import { createTestApp, TFile } from "obsidian";
import { exists, makeTempVault, mkdirp, writeFile } from "./testUtils";

// The vault lives one level down, so anything a bad path writes "outside the vault"
// still lands inside the temp dir and gets cleaned up.
let tmp: ReturnType<typeof makeTempVault>;
let vaultDir: string;

beforeEach(() => {
	tmp = makeTempVault();
	vaultDir = path.join(tmp.dir, "vault");
	fs.mkdirSync(vaultDir);
	const app = createTestApp(vaultDir);
	movingUtil.init(app);
	templaterUtil.init(app);
	vi.spyOn(loggerUtil, "error").mockImplementation(() => {});
});

afterEach(() => {
	vi.restoreAllMocks();
	tmp.cleanup();
});

describe("destination path safety", () => {
	it("refuses a destination that climbs out of the vault with '..'", async () => {
		mkdirp(vaultDir, "Projects");
		writeFile(vaultDir, "note.md", "keep me");
		const outcome = await movingUtil.moveFile(new TFile("note.md"), "Projects/../../outside", { fuzzyMatching: true });
		expect(outcome).toBe("invalid_path");
		expect(exists(vaultDir, "note.md")).toBe(true);
		expect(fs.existsSync(path.join(tmp.dir, "outside"))).toBe(false);
	});

	it("refuses a destination that still contains an unfilled $2 placeholder", async () => {
		writeFile(vaultDir, "note.md", "");
		const outcome = await movingUtil.moveFile(new TFile("note.md"), "Scrolls/$2", { fuzzyMatching: false });
		expect(outcome).toBe("invalid_path");
		expect(exists(vaultDir, "Scrolls")).toBe(false);
	});

	it("treats leading, trailing and doubled slashes as the plain folder path", async () => {
		writeFile(vaultDir, "note.md", "");
		const file = new TFile("note.md");
		const outcome = await movingUtil.moveFile(file, "/Archive//2026/", { fuzzyMatching: false });
		expect(outcome).toBe("moved");
		expect(file.path).toBe("Archive/2026/note.md");
		expect(exists(vaultDir, "Archive/2026/note.md")).toBe(true);
	});

	it("is a no-op (not a re-move) when a trailing-slash destination is the current folder", async () => {
		writeFile(vaultDir, "Archive/note.md", "");
		const outcome = await movingUtil.moveFile(new TFile("Archive/note.md"), "Archive/", { fuzzyMatching: false });
		expect(outcome).toBe("no_op");
	});
});

describe("normalizeFolderPath", () => {
	it("trims slashes, '.' segments and surrounding spaces", () => {
		expect(normalizeFolderPath("/A//./B/ ")).toBe("A/B");
		expect(normalizeFolderPath("Scrolls/ 42")).toBe("Scrolls/42");
	});

	it("rejects '..', unfilled placeholders and paths that end up empty", () => {
		expect(normalizeFolderPath("A/../B")).toBeNull();
		expect(normalizeFolderPath("Courses/$1")).toBeNull();
		expect(normalizeFolderPath("/")).toBeNull();
		expect(normalizeFolderPath("  ")).toBeNull();
	});

	it("keeps unicode and emoji folder names as they are", () => {
		expect(normalizeFolderPath("Kurser/Hälsa 🍎")).toBe("Kurser/Hälsa 🍎");
	});
});
