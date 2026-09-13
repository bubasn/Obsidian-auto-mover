import settingsIO from "IO/SettingsIO";
import timerUtil from "Utils/TimerUtil";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { MATCH_STRATEGIES, MATCH_STRATEGY_LABELS, type MatchStrategy } from "Models/MatchStrategy";
import type { ExclusionRule } from "Models/ExclusionRule";
import type { Rule } from "Models/Rule";
import type AutoMoverPlugin from "main";
import { type App, PluginSettingTab, Setting } from "obsidian";
import { renderExclusionsSection } from "./ExclusionsSection";
import { renderGlobalPreview } from "./GlobalPreview";
import { renderRulesSection } from "./RulesSection";

export class SettingsTab extends PluginSettingTab {
	plugin: AutoMoverPlugin;

	constructor(app: App, plugin: AutoMoverPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/**
	 * Runs once whenever the tab is opened (or Import Settings replaces everything).
	 * Every routine rule/exclusion edit - add, duplicate, delete, field change - is
	 * handled incrementally by RulesSection/ExclusionsSection/RuleCard instead of
	 * calling this again, specifically so the scroll position never resets: rebuilding
	 * the whole tab via containerEl.empty() discards the DOM nodes you were scrolled
	 * to, which is what caused the "every click jumps to the top" bug.
	 */
	display = () => {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass("amr-settings");

		new Setting(containerEl).setName("General").setHeading();

		new Setting(containerEl)
			.setName("Move on open")
			.setDesc("Move a note as soon as it's opened, if it matches a rule below.")
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.moveOnOpen).onChange(async (value) => {
					this.plugin.settings.moveOnOpen = value;
					await this.plugin.saveData(this.plugin.settings);
				}),
			);

		new Setting(containerEl)
			.setName("Move on save")
			.setDesc("Move a note whenever it's saved, if it matches a rule below.")
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.moveOnSave).onChange(async (value) => {
					this.plugin.settings.moveOnSave = value;
					await this.plugin.saveData(this.plugin.settings);
				}),
			);

		new Setting(containerEl)
			.setName("Show a popup when a note isn't moved")
			.setDesc(
				"Off by default: only a successful move raises a popup (\"Moved N files to ...\"). Skipped/failed moves (ambiguous match, duplicate name, missing folder, etc.) are still written to the console - turn this on to also see them as popups.",
			)
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.notifyOnSkip).onChange(async (value) => {
					this.plugin.settings.notifyOnSkip = value;
					await this.plugin.saveData(this.plugin.settings);
				}),
			);

		new Setting(containerEl)
			.setName("Move all files now")
			.setDesc("Go through every note in the vault once and move the ones that match a rule below.")
			.addButton((button) => {
				button.setButtonText("Move files");
				button.setCta();
				button.onClick(async () => {
					this.plugin.goThroughAllFiles();
				});
			});

		let timerInputEl: HTMLInputElement | null = null;
		let timerHintEl: HTMLElement | null = null;
		const validateTimerFormat = (value: string) => {
			if (!timerHintEl) return;
			const valid = /^\d{1,3}:\d{1,2}:\d{1,2}$/.test(value.trim());
			timerHintEl.setText(valid ? "" : "Invalid format - use hh:mm:ss, e.g. 00:05:00.");
			timerHintEl.classList.toggle("amr-field-error", !valid);
			timerHintEl.hidden = valid;
		};
		const timerSetting = new Setting(containerEl)
			.setName("Move on a timer")
			.setDesc(
				"Repeat \"Move files\" automatically on an interval, formatted hh:mm:ss (e.g. 00:05:00 = every 5 minutes). A timer of 0 does nothing.",
			)
			.setClass("timer-setting")
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.automaticMoving).onChange(async (value) => {
					this.plugin.settings.automaticMoving = value;
					if (timerInputEl) timerInputEl.disabled = !value;
					await this.plugin.saveData(this.plugin.settings);
					this.app.workspace.trigger("AutoMover:automatic-moving-update", this.plugin.settings);
				}),
			)
			.addText((cb) => {
				timerInputEl = cb.inputEl;
				cb.setDisabled(!this.plugin.settings.automaticMoving)
					.setValue(timerUtil.formatTime(this.plugin.settings.timer))
					.setPlaceholder("hh:mm:ss")
					.onChange(async (value) => {
						this.plugin.settings.timer = timerUtil.parseTimeToMs(value);
						await this.plugin.saveData(this.plugin.settings);
						this.app.workspace.trigger("AutoMover:automatic-moving-update", this.plugin.settings);
						validateTimerFormat(value);
					});
			});
		timerHintEl = timerSetting.settingEl.createDiv({ cls: "amr-field-hint amr-timer-hint" });
		validateTimerFormat(timerUtil.formatTime(this.plugin.settings.timer));

		new Setting(containerEl).setName("Folder matching").setHeading();

		const matchStrategySetting = new Setting(containerEl)
			.setName("Default match strategy")
			.setDesc("How a rule's destination is matched against existing sibling folders. Each rule's ⚙ button can override this.")
			.addDropdown((dropdown) => {
				for (const strategy of MATCH_STRATEGIES) {
					dropdown.addOption(strategy, MATCH_STRATEGY_LABELS[strategy]);
				}
				dropdown.setValue(this.plugin.settings.defaultMatchStrategy);
				dropdown.onChange(async (value) => {
					this.plugin.settings.defaultMatchStrategy = value as MatchStrategy;
					await this.plugin.saveData(this.plugin.settings);
				});
			});
		matchStrategySetting.settingEl.toggleVisibility(this.plugin.settings.fuzzyFolderMatching);

		new Setting(containerEl)
			.setName("Fuzzy folder matching")
			.setDesc(
				"When a rule's destination doesn't exist yet, look for an existing sibling folder that matches instead of always creating a new one (e.g. a rule pointing at \"1DL042\" can route into an existing \"1DL042 - Programmering\" folder). If several sibling folders match ambiguously, the move is skipped and a warning is logged rather than guessing.",
			)
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.fuzzyFolderMatching).onChange(async (value) => {
					this.plugin.settings.fuzzyFolderMatching = value;
					matchStrategySetting.settingEl.toggleVisibility(value);
					await this.plugin.saveData(this.plugin.settings);
				}),
			);

		new Setting(containerEl)
			.setName("Auto-create missing folders")
			.setDesc(
				"When a rule's destination folder doesn't exist yet, create it. Turn this off to skip the move instead (fail-safe, same as an ambiguous fuzzy match) until the folder exists. Each rule's ⚙ button can override this.",
			)
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.autoCreateFolders).onChange(async (value) => {
					this.plugin.settings.autoCreateFolders = value;
					await this.plugin.saveData(this.plugin.settings);
				}),
			);

		new Setting(containerEl).setName("Templates").setHeading();

		new Setting(containerEl)
			.setName("Templates folder")
			.setDesc(
				"Restrict the folder-note template picker (each rule's ⚙ options) to files inside this folder, instead of searching the whole vault. Leave blank to search everywhere.",
			)
			.addText((cb) => {
				cb.setValue(this.plugin.settings.templatesFolder)
					.setPlaceholder("e.g. Templates")
					.onChange(async (value) => {
						this.plugin.settings.templatesFolder = value;
						await this.plugin.saveData(this.plugin.settings);
					});
				attachFolderSuggest(this.app, cb.inputEl, async (path) => {
					this.plugin.settings.templatesFolder = path;
					cb.setValue(path);
					await this.plugin.saveData(this.plugin.settings);
				});
			});

		new Setting(containerEl).setName("Advanced").setHeading();

		new Setting(containerEl)
			.setName("Debug logging")
			.setDesc("Log verbose debug messages to the developer console (Ctrl+Shift+I). Leave off unless diagnosing an issue.")
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.debugLogging).onChange(async (value) => {
					this.plugin.settings.debugLogging = value;
					await this.plugin.saveData(this.plugin.settings);
				}),
			);

		new Setting(containerEl)
			.setName("Export/Import settings")
			.setDesc(
				"Import replaces all current settings. If your device doesn't offer a file picker, the file is exported to/imported from the vault root as AutoMover_settings.json (json files aren't visible in the vault by default).",
			)
			.addButton((button) => {
				button.setButtonText("Export");
				button.onClick(async () => {
					settingsIO.exportSettings(this.plugin.settings);
				});
			})
			.addButton((button) => {
				button.setButtonText("Import");
				button.onClick(async () => {
					const importedSettings = await settingsIO.importSettings();
					if (importedSettings) {
						this.plugin.settings = importedSettings;
						await this.plugin.saveData(this.plugin.settings);
						this.plugin.app.workspace.trigger("AutoMover:automatic-moving-update", this.plugin.settings);
						this.display();
					}
				});
			});

		// TUTORIAL START
		const tutorialSection = containerEl.createDiv({ cls: "amr-section" });
		const tutorialDetails = tutorialSection.createEl("details", { cls: "amr-section-details" });
		tutorialDetails.createEl("summary", { text: "How matching works", cls: ["setting-item-heading"] });

		tutorialDetails.open = !this.plugin.settings.collapseSections.tutorial;
		tutorialDetails.addEventListener("toggle", async () => {
			this.plugin.settings.collapseSections.tutorial = !tutorialDetails.open;
			await this.plugin.saveData(this.plugin.settings);
		});

		const tutorialBody = tutorialDetails.createDiv({ cls: "amr-section-body" });
		const list = tutorialBody.createEl("ul", { cls: "amr-tutorial-list" });
		list.createEl("li", { text: "Every note is checked against Exclusions first - a match there always wins, no rule ever runs." });
		list.createEl("li", { text: "Otherwise, rules are tried top to bottom; the first one that matches (by file name, tag, or a frontmatter field) wins." });
		list.createEl("li", { text: "A rule's sub-rules (of any match type) are then tried the same way, top to bottom, against a folder within that rule's own destination - the first matching sub-rule wins, or the note lands directly in the parent's folder if none match." });
		list.createEl("li", {
			text: "File name and tag conditions use a plain builder (Exact/Starts with/.../subtags) by default - no regex needed. Type actual regex syntax into the value field and it switches to a raw regex field automatically; \"Type regex instead\"/\"Use simple builder instead\" also switches manually.",
		});
		list.createEl("li", {
			text: "A tag's \"This tag's subtags\" mode matches only tags nested under it (at any depth), not the tag itself - give the exact tag and its subtags separate rules if both need to route somewhere.",
		});
		list.createEl("li", {
			text: "The destination folder has the same idea: a plain base folder, plus a \"Route into a subfolder named after the match\" checkbox that names the subfolder after whatever the subtag/starts-with/ends-with condition matched. Typing \"$\" into the base field (or switching manually) drops to a raw folder field with $1, $2, etc.",
		});
		list.createEl("li", { text: "A tag rule can require multiple tags: \"Any tag (OR)\" matches if at least one listed tag is present, \"All tags (AND)\" requires every one." });
		list.createEl("li", { text: "Each rule's ⚙ button reveals an optional folder-note template, applied only when that rule causes a brand-new folder to be created." });
		list.createEl("li", { text: "Use the \"Try it\" box below to test a sample file name, tags, or frontmatter field before saving - it shows exactly which rule (and sub-rule) would match, and where the note would end up." });

		tutorialBody.createEl("p", { cls: "rule_title", text: "Example" });
		const examplesList = tutorialBody.createEl("ul", { cls: "amr-tutorial-list" });
		const example1 = examplesList.createEl("li");
		example1.createSpan({ text: 'A frontmatter rule "Project" = "Website Redesign" → ' });
		example1.createEl("code", { text: "Projects/Website Redesign" });
		example1.createSpan({ text: ", with a tag sub-rule for " });
		example1.createEl("code", { text: "#meeting" });
		example1.createSpan({ text: " → " });
		example1.createEl("code", { text: "Meetings" });
		example1.createSpan({
			text: " routes a project note tagged #meeting into \"Projects/Website Redesign/Meetings\", and every other project note straight into \"Projects/Website Redesign\".",
		});
		// TUTORIAL END

		const cardRegistry = new Map<Rule | ExclusionRule, HTMLElement>();
		const globalPreview = renderGlobalPreview(containerEl, this.plugin, cardRegistry);

		let rulesSectionHandle: ReturnType<typeof renderRulesSection> | null = null;
		let exclusionsSectionHandle: ReturnType<typeof renderExclusionsSection> | null = null;

		let saveTimeout: ReturnType<typeof setTimeout> | null = null;
		const onChange = () => {
			if (saveTimeout) clearTimeout(saveTimeout);
			saveTimeout = setTimeout(() => {
				this.plugin.saveData(this.plugin.settings);
			}, 500);
			globalPreview.update();
			rulesSectionHandle?.updateCount();
			exclusionsSectionHandle?.updateCount();
		};

		rulesSectionHandle = renderRulesSection(containerEl, this.plugin, {
			app: this.app,
			onChange,
			registerCard: (rule, el) => cardRegistry.set(rule, el),
			unregisterCard: (rule) => cardRegistry.delete(rule),
			templatesFolder: this.plugin.settings.templatesFolder || undefined,
			autoCreateFoldersDefault: this.plugin.settings.autoCreateFolders,
		});

		exclusionsSectionHandle = renderExclusionsSection(containerEl, this.plugin, {
			app: this.app,
			onChange,
			registerCard: (exclusion, el) => cardRegistry.set(exclusion, el),
			unregisterCard: (exclusion) => cardRegistry.delete(exclusion),
		});
	};
}
