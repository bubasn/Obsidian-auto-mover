import { buildSettings, type AutoMoverSettings } from "Settings/Settings";
import { migrateSettings } from "Settings/Migrations";
import loggerUtil from "Utils/LoggerUtil";
import { TFile } from "obsidian";
import type { App } from "obsidian";

class SettingsIO {
	private static instance: SettingsIO;
	private app: App;

	private constructor() {}

	public static getInstance(): SettingsIO {
		if (!SettingsIO.instance) {
			SettingsIO.instance = new SettingsIO();
		}
		return SettingsIO.instance;
	}

	public init(app: App): void {
		this.app = app;
	}

	public async exportSettings(settings: AutoMoverSettings) {
		try {
			if (!this.app) {
				throw new Error("App reference not set");
			}
			const settingsData = JSON.stringify(settings, null, 2);

			if (!this.canUseBrowserDownload()) {
				return this.exportToVault(settingsData);
			}

			const blob = new Blob([settingsData], { type: "application/json" });
			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = url;
			link.download = "AutoMover_settings.json";
			document.body.appendChild(link);
			link.click();
			link.remove();
			window.setTimeout(() => URL.revokeObjectURL(url), 1000);

			loggerUtil.infoNotice("Settings exported successfully");
			return true;
		} catch (error) {
			loggerUtil.errorNotice("Failed to export settings", error);
			return false;
		}
	}

	private async exportToVault(settingsData: string): Promise<boolean> {
		try {
			const filename = "AutoMover_settings.json";
			const existing = this.app.vault.getAbstractFileByPath(filename);
			if (existing instanceof TFile) await this.app.vault.modify(existing, settingsData);
			else await this.app.vault.create(filename, settingsData);
			loggerUtil.infoNotice(`Settings exported to vault: ${filename}`);
			return true;
		} catch (error) {
			loggerUtil.errorNotice("Failed to export settings to vault", error);
			return false;
		}
	}

	public async importSettings(): Promise<AutoMoverSettings | null> {
		try {
			if (!this.app) {
				throw new Error("App reference not set");
			}
			if (!this.canUseFilePicker()) {
				return this.importFromVault();
			}
			const fileContent = await this.pickJsonFile();
			if (fileContent === null) {
				return null;
			}
			const importedSettings = this.parseSettings(fileContent);
			if (importedSettings == null) {
				loggerUtil.warnNotice("Invalid settings file format");
				return null;
			}
			loggerUtil.infoNotice("Settings imported successfully");
			return importedSettings;
		} catch (error) {
			loggerUtil.errorNotice("Failed to import settings", error);
			return null;
		}
	}

	private async importFromVault(): Promise<AutoMoverSettings | null> {
		try {
			const filename = "AutoMover_settings.json";
			const file = this.app.vault.getAbstractFileByPath(filename);
			if (!file || !(file instanceof TFile)) {
				loggerUtil.warnNotice(`Could not find ${filename} in vault`);
				return null;
			}
			const fileContent = await this.app.vault.read(file);
			const importedSettings = this.parseSettings(fileContent);
			if (importedSettings == null) {
				loggerUtil.warnNotice("Invalid settings file format");
				return null;
			}
			loggerUtil.infoNotice("Settings imported from vault successfully");
			return importedSettings;
		} catch (error) {
			loggerUtil.errorNotice("Failed to import settings from vault", error);
			return null;
		}
	}

	private canUseBrowserDownload(): boolean {
		return typeof URL !== "undefined" && typeof URL.createObjectURL === "function" && typeof document !== "undefined";
	}

	private canUseFilePicker(): boolean {
		return typeof document !== "undefined" && typeof Blob !== "undefined" && typeof Blob.prototype.text === "function";
	}

	private pickJsonFile(): Promise<string | null> {
		return new Promise((resolve) => {
			const input = document.createElement("input");
			input.type = "file";
			input.accept = "application/json,.json";
			input.style.display = "none";

			const cleanup = () => {
				input.remove();
			};

			input.addEventListener("change", async () => {
				const file = input.files?.[0];
				if (!file) {
					cleanup();
					resolve(null);
					return;
				}
				try {
					resolve(await file.text());
				} catch (error) {
					loggerUtil.errorNotice("Failed to read settings file", error);
					resolve(null);
				} finally {
					cleanup();
				}
			});

			input.addEventListener("cancel", () => {
				cleanup();
				resolve(null);
			});

			document.body.appendChild(input);
			input.click();
		});
	}

	/**
	 * Migrates, validates, then fills in the defaults - same as loading data.json, so an
	 * older export (missing e.g. `autoCreateFolders` or `collapseSections`) doesn't leave
	 * those settings undefined. Null when the file isn't a usable settings object.
	 */
	private parseSettings(fileContent: string): AutoMoverSettings | null {
		const parsed = JSON.parse(fileContent);
		if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
		if (!this.validateSettings(migrateSettings(JSON.parse(fileContent)))) return null;
		return buildSettings(parsed);
	}

	/**
	 * `settings` has already been through `migrateSettings()` by the time this runs,
	 * so it's already in the current (v3+) shape - `rules`/`exclusionRules`, not the
	 * old `movingRules`/`tagRules`/`projectRules` (those are deleted during
	 * migration). Validate against the current shape, not the shape being migrated
	 * away from.
	 */
	private validateSettings(settings: any): settings is AutoMoverSettings {
		if (!settings) return false;
		if (typeof settings.moveOnOpen !== "boolean") return false;
		if (!Array.isArray(settings.rules)) return false;
		if (!Array.isArray(settings.exclusionRules)) return false;
		if (typeof settings.automaticMoving !== "boolean") return false;
		if (settings.timer !== null && typeof settings.timer !== "number") return false;
		return true;
	}
}

const settingsIO = SettingsIO.getInstance();
export default settingsIO;
