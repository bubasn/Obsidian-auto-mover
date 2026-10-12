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
		const save = () => this.plugin.saveSettings();

		if (this.plugin.settingsUnreadable) {
			containerEl.createEl("p", {
				cls: "amr-section-desc mod-warning",
				attr: { role: "alert" },
				text: "data.json couldn't be read, so these are the default settings and changes are not saved. Fix or delete the file and reload the plugin, or import a settings backup.",
			});
		}

		containerEl.createEl("p", {
			cls: "amr-section-desc amr-intro",
			text: "Moves notes into folders by rules on their file name, tags or frontmatter. Set when moving happens, add rules, then add exclusions for notes that must never move.",
		});

		// 1. When to move ---------------------------------------------------------
		new Setting(containerEl).setName("When to move").setHeading();

		new Setting(containerEl)
			.setName("Move on open")
			.setDesc("Move a note when you open it, if a rule matches. With this or Move on save on, renaming a file also checks it.")
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.moveOnOpen).onChange(async (value) => {
					this.plugin.settings.moveOnOpen = value;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Move on save")
			.setDesc(
				"Move a note after it changes, once Obsidian has re-read its tags and frontmatter. This also catches notes created by sync or templates. Other files (PDFs, images, canvases) move when they change.",
			)
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.moveOnSave).onChange(async (value) => {
					this.plugin.settings.moveOnSave = value;
					await save();
				}),
			);

		let timerInputEl: HTMLInputElement | null = null;
		let timerHintEl: HTMLElement | null = null;
		const isValidTimer = (value: string) => /^\d{1,3}:\d{1,2}:\d{1,2}$/.test(value.trim());
		const showTimerValidity = (value: string) => {
			if (!timerHintEl || !timerInputEl) return;
			const valid = isValidTimer(value);
			timerHintEl.setText(valid ? "" : "Use hh:mm:ss, e.g. 00:05:00. The timer keeps its previous value until this is valid.");
			timerHintEl.hidden = valid;
			timerInputEl.setAttribute("aria-invalid", String(!valid));
		};
		const timerSetting = new Setting(containerEl)
			.setName("Move on a timer")
			.setDesc("Run \"Move all files now\" on an interval (hh:mm:ss, e.g. 00:05:00 = every 5 minutes). The first run is one interval after you turn it on.")
			.setClass("timer-setting")
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.automaticMoving).onChange(async (value) => {
					this.plugin.settings.automaticMoving = value;
					if (timerInputEl) timerInputEl.disabled = !value;
					await save();
					this.app.workspace.trigger("AutoMover:automatic-moving-update", this.plugin.settings);
				}),
			)
			.addText((cb) => {
				timerInputEl = cb.inputEl;
				cb.inputEl.setAttribute("aria-label", "Timer interval (hh:mm:ss)");
				cb.setDisabled(!this.plugin.settings.automaticMoving)
					.setValue(timerUtil.formatTime(this.plugin.settings.timer))
					.setPlaceholder("hh:mm:ss")
					.onChange(async (value) => {
						showTimerValidity(value);
						// "5:00" used to be saved as 5 *hours* (h:m with no seconds), and every
						// half-typed value re-armed the timer - only a complete value counts.
						if (!isValidTimer(value)) return;
						this.plugin.settings.timer = timerUtil.parseTimeToMs(value.trim());
						await save();
						this.app.workspace.trigger("AutoMover:automatic-moving-update", this.plugin.settings);
					});
			});
		timerHintEl = timerSetting.settingEl.createDiv({ cls: "amr-field-error amr-timer-hint", attr: { role: "alert" } });
		showTimerValidity(timerUtil.formatTime(this.plugin.settings.timer));

		new Setting(containerEl)
			.setName("Show where a note will go")
			.setDesc(
				"Show a card in the open note with the folder the rules would move it to, updated as you type a tag or property. Green: the folder exists. Orange: it will be created. Red: the note won't move, and why. Hidden while no rule matches. It never moves anything itself.",
			)
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.showDestinationPreview).onChange(async (value) => {
					this.plugin.settings.showDestinationPreview = value;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Move all files now")
			.setDesc("Check every file in the vault once and move the ones that match a rule. Also available as the \"Move files\" command and the ribbon icon.")
			.addButton((button) => {
				button.setButtonText("Move files");
				button.setCta();
				button.onClick(async () => {
					this.plugin.goThroughAllFiles();
				});
			});

		// 2. "Test a note", then 3. Rules and 4. Exclusions -------------------------------
		// The test box sits above the lists it tests, so it stays in reach no matter how
		// long the rule list gets. It only reads `cardRegistry` when its input changes,
		// by which time the cards below have registered themselves.
		const cardRegistry = new Map<Rule | ExclusionRule, HTMLElement>();

		let rulesSectionHandle: ReturnType<typeof renderRulesSection> | null = null;
		let exclusionsSectionHandle: ReturnType<typeof renderExclusionsSection> | null = null;
		let globalPreview: ReturnType<typeof renderGlobalPreview> | null = null;

		let saveTimeout: ReturnType<typeof setTimeout> | null = null;
		const onChange = () => {
			if (saveTimeout) clearTimeout(saveTimeout);
			saveTimeout = setTimeout(() => {
				this.plugin.saveSettings();
			}, 500);
			globalPreview?.update();
			rulesSectionHandle?.updateCount();
			exclusionsSectionHandle?.updateCount();
		};

		const previewSection = containerEl.createDiv({ cls: "amr-section" });
		new Setting(previewSection).setName("Test a note").setHeading();
		globalPreview = renderGlobalPreview(previewSection, this.plugin, cardRegistry);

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

		// 5. Advanced (collapsed) ------------------------------------------------------------
		const advanced = this.createCollapsible(containerEl, "Advanced", false);

		new Setting(advanced).setName("Folder matching").setHeading();

		const matchStrategySetting = new Setting(advanced)
			.setName("Default match strategy")
			.setDesc("How a missing folder name is compared with the names of existing sibling folders. A rule's \"More options\" can override this.")
			.addDropdown((dropdown) => {
				for (const strategy of MATCH_STRATEGIES) {
					dropdown.addOption(strategy, MATCH_STRATEGY_LABELS[strategy]);
				}
				dropdown.setValue(this.plugin.settings.defaultMatchStrategy);
				dropdown.onChange(async (value) => {
					this.plugin.settings.defaultMatchStrategy = value as MatchStrategy;
					await save();
				});
			});

		new Setting(advanced)
			.setName("Fuzzy folder matching")
			.setDesc(
				"If a rule's folder doesn't exist, use an existing sibling folder that matches it. For example, \"Courses/1DL042\" goes into an existing \"Courses/1DL042 - Programmering\". Matching ignores letter case and needs a word boundary. If several folders match, the note is not moved.",
			)
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.fuzzyFolderMatching).onChange(async (value) => {
					this.plugin.settings.fuzzyFolderMatching = value;
					matchStrategySetting.settingEl.toggleVisibility(value);
					await save();
				}),
			);
		// The strategy only matters with fuzzy matching on - keep it right below that toggle.
		advanced.appendChild(matchStrategySetting.settingEl);
		matchStrategySetting.settingEl.toggleVisibility(this.plugin.settings.fuzzyFolderMatching);

		new Setting(advanced)
			.setName("Create missing folders")
			.setDesc("Create a rule's folder if it doesn't exist. Turn off to skip the move until the folder exists. A rule's \"More options\" can override this.")
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.autoCreateFolders).onChange(async (value) => {
					this.plugin.settings.autoCreateFolders = value;
					await save();
				}),
			);

		new Setting(advanced)
			.setName("Templates folder")
			.setDesc("Only suggest folder-note templates from this folder. Leave empty to search the whole vault.")
			.addText((cb) => {
				cb.setValue(this.plugin.settings.templatesFolder)
					.setPlaceholder("e.g. Templates")
					.onChange(async (value) => {
						this.plugin.settings.templatesFolder = value;
						await save();
					});
				cb.inputEl.setAttribute("aria-label", "Templates folder");
				attachFolderSuggest(this.app, cb.inputEl, async (path) => {
					this.plugin.settings.templatesFolder = path;
					cb.setValue(path);
					await save();
				});
			});

		new Setting(advanced).setName("Notifications and logging").setHeading();

		new Setting(advanced)
			.setName("Show a notice when a note isn't moved")
			.setDesc("A successful move always shows a notice. Turn this on to also see skipped moves (duplicate name, ambiguous folder, missing folder, errors). They are always written to the developer console.")
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.notifyOnSkip).onChange(async (value) => {
					this.plugin.settings.notifyOnSkip = value;
					await save();
				}),
			);

		new Setting(advanced)
			.setName("Debug logging")
			.setDesc("Log how every destination was resolved (exact, fuzzy, created, ambiguous) to the developer console (Ctrl+Shift+I).")
			.addToggle((cb) =>
				cb.setValue(this.plugin.settings.debugLogging).onChange(async (value) => {
					this.plugin.settings.debugLogging = value;
					await save();
				}),
			);

		new Setting(advanced).setName("Backup").setHeading();

		new Setting(advanced)
			.setName("Export or import settings")
			.setDesc(
				"Saves or loads all settings as one JSON file. Import replaces everything, and settings from the original AutoMover are converted. Without a file picker (mobile), the file is AutoMover_settings.json in the vault root.",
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
						// Importing is a deliberate replace, so it may overwrite an unreadable data.json.
						this.plugin.settingsUnreadable = false;
						await save();
						this.plugin.app.workspace.trigger("AutoMover:automatic-moving-update", this.plugin.settings);
						this.display();
					}
				});
			});

		// 6. Help (collapsible, remembers its state) ------------------------------------------
		const tutorialBody = this.createCollapsible(containerEl, "How matching works", !this.plugin.settings.collapseSections.tutorial, async (open) => {
			this.plugin.settings.collapseSections.tutorial = !open;
			await save();
		});
		this.renderTutorial(tutorialBody);
	};

	/** A <details> section with a heading-styled <summary>; returns the body to fill. Keyboard-operable for free (Enter/Space on the summary). */
	private createCollapsible(containerEl: HTMLElement, title: string, open: boolean, onToggle?: (open: boolean) => void): HTMLElement {
		const section = containerEl.createDiv({ cls: "amr-section" });
		const details = section.createEl("details", { cls: "amr-section-details" });
		details.createEl("summary", { text: title, cls: "setting-item-heading amr-summary" });
		details.open = open;
		if (onToggle) details.addEventListener("toggle", () => onToggle(details.open));
		return details.createDiv({ cls: "amr-section-body" });
	}

	private renderTutorial(body: HTMLElement): void {
		const list = body.createEl("ul", { cls: "amr-tutorial-list" });
		const items = [
			"Exclusions are checked first. A note that matches one is never moved.",
			"Then rules are tried from top to bottom, and the first rule that matches wins. Drag the handle, or focus it and press the Up/Down arrow keys, to change the order.",
			"A rule matches on the file name (including the extension, e.g. \"Invoice.md\"), on tags, or on a frontmatter field. A tag rule can list several tags: \"Any tag (OR)\" needs one of them, \"All tags (AND)\" needs every one.",
			"The simple builder (Exact / Starts with / Ends with / Contains, or Exact tag / This tag's subtags) writes the regex for you. File-name matching ignores the extension, so \"Exact match: Invoice\" matches \"Invoice.md\". Type real regex syntax, or press \"Type regex instead\", to write the pattern yourself.",
			"\"This tag's subtags\" matches only tags below the tag (at any depth), not the tag itself.",
			"In the folder, $1, $2, ... are replaced by the pattern's capture groups. \"Route into a subfolder named after the match\" adds /$1 for you. If the pattern has no such group, the note is not moved.",
			"Sub-rules are tried only after their parent rule matched, and move the note into a folder inside the parent's folder. \"./\" means the parent's folder itself. If no sub-rule matches, the note goes to the parent's folder.",
			"A folder can't contain \"..\". A note is never moved onto an existing file with the same name.",
			"A rule's \"More options\" can set a folder-note template. It is used only when that rule creates a new folder.",
			"Use \"Test a note\" to see which rule matches a file name, tags or frontmatter, and where the note would go.",
			"Turn on \"Show where a note will go\" to see the same answer in the note itself, updated as you type a tag.",
		];
		for (const text of items) list.createEl("li", { text });

		body.createEl("p", { cls: "rule_title", text: "Example" });
		const example = body.createEl("p", { cls: "amr-section-desc" });
		example.createSpan({ text: "A frontmatter rule \"Project\" = \"Website Redesign\" → " });
		example.createEl("code", { text: "Projects/Website Redesign" });
		example.createSpan({ text: ", with a tag sub-rule " });
		example.createEl("code", { text: "#meeting" });
		example.createSpan({ text: " → " });
		example.createEl("code", { text: "Meetings" });
		example.createSpan({ text: ". Project notes tagged #meeting go to \"Projects/Website Redesign/Meetings\", and all other project notes go to \"Projects/Website Redesign\"." });
	}
}
