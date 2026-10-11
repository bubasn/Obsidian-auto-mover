import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import settingsIO from "IO/SettingsIO";
import { buildSettings } from "Settings/Settings";
import loggerUtil from "Utils/LoggerUtil";
import { createTestApp } from "obsidian";
import { makeTempVault, readFile, writeFile } from "./testUtils";

// Under Node there's no `document`, so SettingsIO takes its vault-file path
// (AutoMover_settings.json in the vault root) - the same path Obsidian mobile uses.
let vault: ReturnType<typeof makeTempVault>;

beforeEach(() => {
	vault = makeTempVault();
	settingsIO.init(createTestApp(vault.dir) as never);
	vi.spyOn(loggerUtil, "infoNotice").mockImplementation(() => {});
	vi.spyOn(loggerUtil, "warnNotice").mockImplementation(() => {});
	vi.spyOn(loggerUtil, "errorNotice").mockImplementation(() => {});
});

afterEach(() => {
	vi.restoreAllMocks();
	vault.cleanup();
});

describe("SettingsIO (vault file)", () => {
	it("imports an original-AutoMover export, migrated and with every default filled in", async () => {
		writeFile(
			vault.dir,
			"AutoMover_settings.json",
			JSON.stringify({ moveOnOpen: true, automaticMoving: false, timer: null, movingRules: [{ regex: "Invoice", folder: "Finance" }], exclusionRules: [] }),
		);
		const imported = await settingsIO.importSettings();
		expect(imported?.rules).toHaveLength(1);
		expect(imported?.rules[0].folder).toBe("Finance");
		expect(imported?.autoCreateFolders).toBe(true);
		expect(imported?.templatesFolder).toBe("");
		expect(imported?.collapseSections).toEqual({ tutorial: false });
	});

	it("rejects a file that isn't a settings object", async () => {
		writeFile(vault.dir, "AutoMover_settings.json", "[1, 2, 3]");
		expect(await settingsIO.importSettings()).toBeNull();
	});

	it("export then import round-trips, and a second export overwrites the first", async () => {
		const settings = buildSettings({ schemaVersion: 3, rules: [{ matchType: "tag", tags: ["^#a$"], folder: "A" }] });
		expect(await settingsIO.exportSettings(settings)).toBe(true);
		settings.rules[0].folder = "B";
		expect(await settingsIO.exportSettings(settings)).toBe(true);
		expect(JSON.parse(readFile(vault.dir, "AutoMover_settings.json")).rules[0].folder).toBe("B");
		const imported = await settingsIO.importSettings();
		expect(imported?.rules[0].folder).toBe("B");
	});
});
