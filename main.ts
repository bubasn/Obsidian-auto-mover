import settingsIO from "IO/SettingsIO";
import * as Settings from "Settings/Settings";
import { migrateSettings } from "Settings/Migrations";
import { SettingsTab } from "Settings/SettingsTab";
import { isMatcherIncomplete } from "Models/Matcher";
import loggerUtil from "Utils/LoggerUtil";
import movingUtil, { type MoveOutcome } from "Utils/MovingUtil";
import ruleEngineUtil from "Utils/RuleEngineUtil";
import templaterUtil from "Utils/TemplaterUtil";
import timerUtil from "Utils/TimerUtil";
import * as obsidian from "obsidian";
import type { NoteContext } from "Utils/MatcherUtil";

declare module "obsidian" {
	interface Workspace {
		on(name: "AutoMover:automatic-moving-update", callback: () => void, ctx?: unknown): EventRef;
	}
}

const OUTCOME_LABELS: Partial<Record<MoveOutcome, string>> = {
	moved: "moved",
	duplicate: "not moved - duplicate name",
	invalid_path: "failed to move",
	error: "failed to move",
	ambiguous: "skipped - ambiguous folder match (check console)",
};

export default class AutoMoverPlugin extends obsidian.Plugin {
	settings: Settings.AutoMoverSettings;

	async onload() {
		movingUtil.init(this.app);
		templaterUtil.init(this.app);
		settingsIO.init(this.app);
		this.settings = migrateSettings(Object.assign({}, Settings.DEFAULT_SETTINGS, await this.loadData()));
		loggerUtil.init(this);
		this.addSettingTab(new SettingsTab(this.app, this));

		this.automaticMoving();

		if (!this.areMovingTriggersEnabled()) return;
		if (!this.areThereRulesToApply()) return;

		this.registerEvent(
			this.app.workspace.on("file-open", async (file: obsidian.TFile) => {
				if (!this.settings.moveOnOpen) return;
				if (file == null || file.path == null) return;
				if (this.isFileExcluded(file)) return;
				const result = await this.matchAndMoveFile(file);
				if (result != null && result !== "no_op") {
					const label = OUTCOME_LABELS[result];
					if (label) loggerUtil.infoNotice(`1 file ${label}.`);
				}
			}),
		);

		this.registerEvent(
			this.app.workspace.on("AutoMover:automatic-moving-update", () => {
				loggerUtil.debug("Automatic moving update");
				this.automaticMoving();
			}),
		);

		this.addCommand({
			id: "AutoMover:move-files",
			name: "Move files",
			callback: () => {
				this.goThroughAllFiles();
			},
		});

		this.addRibbonIcon("file-input", "AutoMover: Move files", () => {
			this.goThroughAllFiles();
		});
	}

	automaticMoving() {
		if (!this.settings.automaticMoving) return;
		if (this.settings.timer == null || this.settings.timer <= 0) return;
		this.goThroughAllFiles({ silentIfUnchanged: true });
		timerUtil.startTimer(this.automaticMoving.bind(this), this.settings.timer);
	}

	async goThroughAllFiles(options: { silentIfUnchanged?: boolean } = {}) {
		const candidates: obsidian.TFile[] = [];
		for (const file of this.app.vault.getFiles()) {
			if (file == null || file.path == null) continue;
			if (this.isFileExcluded(file)) continue;
			candidates.push(file);
		}

		const results = await Promise.all(candidates.map((file) => this.matchAndMoveFile(file)));

		const counts: Partial<Record<MoveOutcome, number>> = {};
		for (const result of results) {
			if (result == null || result === "no_op") continue;
			counts[result] = (counts[result] ?? 0) + 1;
		}

		if (options.silentIfUnchanged && (counts.moved ?? 0) === 0) return;

		const lines: string[] = [];
		for (const [outcome, count] of Object.entries(counts) as [MoveOutcome, number][]) {
			const label = OUTCOME_LABELS[outcome];
			if (!label || count === 0) continue;
			lines.push(`${count} ${count === 1 ? "file" : "files"} ${label}.`);
		}

		loggerUtil.infoNotice(lines.length === 0 ? "No files needed to be moved." : lines.join("\n"));
	}

	private buildContext(file: obsidian.TFile): NoteContext {
		const cache = this.app.metadataCache.getFileCache(file);
		const tags = cache ? obsidian.getAllTags(cache) : null;
		return {
			fileName: file.name,
			filePath: file.path,
			tags: tags ?? [],
			frontmatter: cache?.frontmatter,
		};
	}

	isFileExcluded(file: obsidian.TFile): boolean {
		if (this.settings.exclusionRules.length === 0) return false;
		return ruleEngineUtil.isExcluded(this.settings.exclusionRules, this.buildContext(file));
	}

	async matchAndMoveFile(file: obsidian.TFile): Promise<MoveOutcome | null> {
		const ctx = this.buildContext(file);
		const match = ruleEngineUtil.findMatchingRule(this.settings.rules, ctx);
		if (match == null) return null;

		const resolution = ruleEngineUtil.resolveDestination(match.rule, ctx);
		if (resolution.path === "") return null;

		return movingUtil.moveFile(file, resolution.path, {
			fuzzyMatching: this.settings.fuzzyFolderMatching,
			matchStrategy: resolution.matchStrategy ?? this.settings.defaultMatchStrategy,
			templatePath: resolution.templatePath,
		});
	}

	async asyncloadSettings() {
		this.settings = migrateSettings(Object.assign({}, Settings.DEFAULT_SETTINGS, await this.loadData()));
	}

	async onunload() {}

	areMovingTriggersEnabled(): boolean {
		return this.settings.moveOnOpen;
	}

	areThereRulesToApply(): boolean {
		return this.settings.rules.some((rule) => rule.folder !== "" && !isMatcherIncomplete(rule));
	}
}
