import settingsIO from "IO/SettingsIO";
import timerUtil from "Utils/TimerUtil";
import { MATCH_STRATEGIES, MATCH_STRATEGY_LABELS, type MatchStrategy } from "Models/MatchStrategy";
import type AutoMoverPlugin from "main";
import { type App, PluginSettingTab, Setting } from "obsidian";
import { exclusionSection } from "./ExclusionSection";
import movingRuleSection from "./MovingRuleSection";
import { tagSection } from "./TagSection";
import { projectSection } from "./ProjectSection";

export class SettingsTab extends PluginSettingTab {
	plugin: AutoMoverPlugin;

	constructor(app: App, plugin: AutoMoverPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display = () => {
		const { containerEl } = this;
		// Every rule-list button (add/duplicate/delete, and a few toggles) re-renders
		// the whole tab by calling this method again. Rebuilding via containerEl.empty()
		// discards the scrolled-to DOM nodes, which snaps the view back to the top -
		// so we save/restore the scroll position across the rebuild.
		const scrollTop = containerEl.scrollTop;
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
			.setName("Move all files now")
			.setDesc("Go through every note in the vault once and move the ones that match a rule below.")
			.addButton((button) => {
				button.setButtonText("Move files");
				button.setCta();
				button.onClick(async () => {
					this.plugin.goThroughAllFiles();
				});
			});

		const automaticMovingContainer = containerEl.createDiv({});
		new Setting(automaticMovingContainer)
			.setName("Move on a timer")
			.setDesc(
				"Repeat \"Move files\" automatically on an interval, formatted hh:mm:ss (e.g. 00:05:00 = every 5 minutes). A timer of 0 does nothing.",
			)
			.setClass("timer-setting")
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.automaticMoving).onChange(async (value) => {
					this.plugin.settings.automaticMoving = value;
					await this.plugin.saveData(this.plugin.settings);
					this.app.workspace.trigger("AutoMover:automatic-moving-update", this.plugin.settings);
					this.display();
				}),
			)
			.addText((cb) =>
				cb
					.setDisabled(!this.plugin.settings.automaticMoving)
					.setValue(timerUtil.formatTime(this.plugin.settings.timer))
					.setPlaceholder("hh:mm:ss")
					.onChange(async (value) => {
						this.plugin.settings.timer = timerUtil.parseTimeToMs(value);
						await this.plugin.saveData(this.plugin.settings);
						this.app.workspace.trigger("AutoMover:automatic-moving-update", this.plugin.settings);
					}),
			);

		new Setting(containerEl).setName("Folder matching").setHeading();

		new Setting(containerEl)
			.setName("Fuzzy folder matching")
			.setDesc(
				"When a rule's destination doesn't exist yet, look for an existing sibling folder that matches instead of always creating a new one (e.g. a rule pointing at \"1DL042\" can route into an existing \"1DL042 - Programmering\" folder). If several sibling folders match ambiguously, the move is skipped and a warning is logged rather than guessing.",
			)
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.fuzzyFolderMatching).onChange(async (value) => {
					this.plugin.settings.fuzzyFolderMatching = value;
					await this.plugin.saveData(this.plugin.settings);
					this.display();
				}),
			);

		if (this.plugin.settings.fuzzyFolderMatching) {
			new Setting(containerEl)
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
		}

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
		list.createEl("li", { text: "Each section below (moving, tag, project) is tried in that order; within a section, the first matching rule wins." });
		list.createEl("li", { text: "\"Match\" fields accept a plain substring or a full regex - both \"Scroll\" and \"Scroll \\d+\" work." });
		list.createEl("li", { text: "Regex capture groups can be reused in the destination folder with $1, $2, etc." });
		list.createEl("li", { text: "Tag rules can require multiple tags: \"Any tag (OR)\" matches if at least one listed tag is present, \"All tags (AND)\" requires every one." });
		list.createEl("li", { text: "Each rule's ⚙ button reveals an optional folder-note template, applied only when that rule causes a brand-new folder to be created." });
		list.createEl("li", { text: "Use the \"Try it\" box at the top of each rule section to test a sample file name or tag before saving - it shows exactly which rule would match and where the note would end up." });

		tutorialBody.createEl("p", { cls: "rule_title", text: "Examples" });
		const examplesList = tutorialBody.createEl("ul", { cls: "amr-tutorial-list" });
		const example1 = examplesList.createEl("li");
		example1.createSpan({ text: "Move files containing \"Scroll\" into a folder named \"Scrolls\": " });
		example1.createEl("code", { text: "Scroll" });
		example1.createSpan({ text: " → " });
		example1.createEl("code", { text: "Scrolls" });

		const example2 = examplesList.createEl("li");
		example2.createSpan({ text: "Move files containing \"Scroll\" followed by a number into a numbered subfolder: " });
		example2.createEl("code", { text: "Scroll (\\d+)" });
		example2.createSpan({ text: " → " });
		example2.createEl("code", { text: "Scrolls/$1" });
		// TUTORIAL END

		movingRuleSection(containerEl, this.plugin, this.display);
		tagSection(containerEl, this.plugin, this.display);
		exclusionSection(containerEl, this.plugin, this.display);
		projectSection(containerEl, this.plugin, this.display);

		containerEl.scrollTop = scrollTop;
	};
}
