import settingsIO from "IO/SettingsIO";
import * as Settings from "Settings/Settings";
import { migrateSettings } from "Settings/Migrations";
import { SettingsTab } from "Settings/SettingsTab";
import exclusionMatcherUtil from "Utils/ExclusionMatcherUtil";
import loggerUtil from "Utils/LoggerUtil";
import movingUtil, { type MoveOutcome } from "Utils/MovingUtil";
import ruleMatcherUtil from "Utils/RuleMatcherUtil";
import templaterUtil from "Utils/TemplaterUtil";
import timerUtil from "Utils/TimerUtil";
import * as obsidian from "obsidian";
import projectMatcherUtil from "Utils/ProjectMatcherUtil";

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

	isFileExcluded(file: obsidian.TFile): boolean {
		if (!this.areThereExcludedFolders()) return false;
		if (!this.areThereRulesToApply()) return false;
		return exclusionMatcherUtil.isFilePathExcluded(file, this.settings.exclusionRules);
	}

	async matchAndMoveFile(file: obsidian.TFile): Promise<MoveOutcome | null> {
		const projectResult = await this.matchAndMoveByProject(file);
		if (projectResult !== null) return projectResult;
		const nameResult = await this.matchAndMoveByName(file);
		if (nameResult !== null) return nameResult;
		return this.matchAndMoveByTag(file);
	}

	async matchAndMoveByName(file: obsidian.TFile): Promise<MoveOutcome | null> {
		const rule = ruleMatcherUtil.getMatchingRuleByName(file, this.settings.movingRules);
		if (rule == null || rule.folder == null) return null;
		const moveOptions = {
			fuzzyMatching: this.settings.fuzzyFolderMatching,
			matchStrategy: rule.matchStrategy ?? this.settings.defaultMatchStrategy,
			templatePath: rule.templatePath,
		};
		if (ruleMatcherUtil.isRegexGrouped(rule)) {
			const matches = ruleMatcherUtil.getGroupMatches(file, rule);
			const finalDestinationPath = ruleMatcherUtil.constructFinalDesinationPath(rule, matches!);
			return movingUtil.moveFile(file, finalDestinationPath, moveOptions);
		}
		return movingUtil.moveFile(file, rule.folder, moveOptions);
	}

	async matchAndMoveByTag(file: obsidian.TFile): Promise<MoveOutcome | null> {
		const cache = this.app.metadataCache.getFileCache(file);
		if (cache == null) return null;
		const tags = obsidian.getAllTags(cache);
		if (tags == null || tags.length === 0) return null;

		const tagRule = ruleMatcherUtil.getMatchingTagRule(tags, this.settings.tagRules);
		if (tagRule == null || tagRule.folder == null) return null;

		const moveOptions = {
			fuzzyMatching: this.settings.fuzzyFolderMatching,
			matchStrategy: tagRule.matchStrategy ?? this.settings.defaultMatchStrategy,
			templatePath: tagRule.templatePath,
		};

		if (ruleMatcherUtil.isRegexGrouped(tagRule)) {
			const matches = ruleMatcherUtil.getGroupMatchesForTagRule(tags, tagRule);
			const finalDestinationPath = ruleMatcherUtil.constructFinalDesinationPath(tagRule, matches!);
			return movingUtil.moveFile(file, finalDestinationPath, moveOptions);
		}
		return movingUtil.moveFile(file, tagRule.folder, moveOptions);
	}

	async matchAndMoveByProject(file: obsidian.TFile): Promise<MoveOutcome | null> {
		const cache = this.app.metadataCache.getFileCache(file);
		if (cache == null) return null;
		if (cache.frontmatter == null) return null;
		if (cache.frontmatter.Project == null && cache.frontmatter.project == null) return null;

		const projectName: string = cache.frontmatter.Project || cache.frontmatter.project;

		const projectRule = projectMatcherUtil.getMatchingProjectRule(projectName, this.settings.projectRules);
		if (projectRule == null || projectRule.folder == null) return null;

		if (projectRule.rules == null || projectRule.rules.length === 0) {
			loggerUtil.debug("No rules defined, moving to project root");
			return movingUtil.moveFile(file, projectRule.folder, {
				fuzzyMatching: this.settings.fuzzyFolderMatching,
				matchStrategy: projectRule.matchStrategy ?? this.settings.defaultMatchStrategy,
				templatePath: projectRule.templatePath,
			});
		}

		const rule = ruleMatcherUtil.getMatchingRuleByName(file, projectRule.rules);

		if (rule == null || rule.folder === "./") {
			loggerUtil.debug("No matching rule or './' destination, moving to project root");
			return movingUtil.moveFile(file, projectRule.folder, {
				fuzzyMatching: this.settings.fuzzyFolderMatching,
				matchStrategy: projectRule.matchStrategy ?? this.settings.defaultMatchStrategy,
				templatePath: projectRule.templatePath,
			});
		}

		const moveOptions = {
			fuzzyMatching: this.settings.fuzzyFolderMatching,
			matchStrategy: rule.matchStrategy ?? this.settings.defaultMatchStrategy,
			templatePath: rule.templatePath,
		};

		if (ruleMatcherUtil.isRegexGrouped(rule)) {
			const matches = ruleMatcherUtil.getGroupMatches(file, rule);
			const ruleDesinationPath = ruleMatcherUtil.constructFinalDesinationPath(rule, matches!);
			const finalDestinationPath = projectMatcherUtil.constructProjectDestinationPath(projectRule, ruleDesinationPath);
			return movingUtil.moveFile(file, finalDestinationPath, moveOptions);
		}
		const finalDestinationPath = projectMatcherUtil.constructProjectDestinationPath(projectRule, rule.folder);
		return movingUtil.moveFile(file, finalDestinationPath, moveOptions);
	}

	async asyncloadSettings() {
		this.settings = migrateSettings(Object.assign({}, Settings.DEFAULT_SETTINGS, await this.loadData()));
	}

	async onunload() {}

	areMovingTriggersEnabled(): boolean {
		return this.settings.moveOnOpen;
	}

	areThereRulesToApply(): boolean {
		return (
			(this.settings.movingRules.length > 0 &&
				this.settings.movingRules.some((rule) => rule.regex !== "" && rule.folder !== "")) ||
			(this.settings.tagRules.length > 0 &&
				this.settings.tagRules.some((rule) => rule.tags.some((tag) => tag !== "") && rule.folder !== "")) ||
			this.areThereProjectRulesToApply()
		);
	}

	areThereProjectRulesToApply(): boolean {
		return (
			this.settings.projectRules.length > 0 &&
			this.settings.projectRules.some((projectRule) => projectRule.projectName !== "" && projectRule.folder !== "")
		);
	}

	areThereExcludedFolders(): boolean {
		return this.settings.exclusionRules.length > 0;
	}

	areRulesValid(): boolean {
		return (
			this.settings.movingRules.every((rule) => rule.regex !== "" && rule.folder !== "") &&
			this.settings.tagRules.every((rule) => rule.tags.some((tag) => tag !== "") && rule.folder !== "")
		);
	}

	areExcludedFoldersValid(): boolean {
		return this.settings.exclusionRules.every((rule) => rule.regex !== "");
	}
}
