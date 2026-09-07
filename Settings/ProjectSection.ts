import { MovingRule } from "Models/MovingRule";
import type AutoMoverPlugin from "main";
import { ProjectRule } from "Models/ProjectRule";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { previewMovingRuleMatch, describeResolution } from "Utils/PreviewUtil";
import projectMatcherUtil from "Utils/ProjectMatcherUtil";
import { setIcon, setTooltip } from "obsidian";
import { renderAdvancedRuleOptions } from "./AdvancedRuleOptions";

function isProjectIncomplete(project: ProjectRule): boolean {
	return project.projectName === "" || project.folder === "";
}

export function projectSection(containerEl: HTMLElement, plugin: AutoMoverPlugin, display: () => void) {
	let saveTimeout: ReturnType<typeof setTimeout> | null = null;
	const debouncedSave = () => {
		if (saveTimeout) clearTimeout(saveTimeout);
		saveTimeout = setTimeout(() => {
			plugin.saveData(plugin.settings);
		}, 500);
	};

	const section = containerEl.createDiv({ cls: "amr-section" });
	const details = section.createEl("details", { cls: "amr-section-details" });
	details.createEl("summary", { text: "Project rules", cls: ["setting-item-heading"] });

	details.open = !plugin.settings.collapseSections.projectRules;
	details.addEventListener("toggle", async () => {
		plugin.settings.collapseSections.projectRules = !details.open;
		await plugin.saveData(plugin.settings);
	});

	const body = details.createDiv({ cls: "amr-section-body" });
	body.createEl("p", {
		cls: "amr-section-desc",
		text: 'Move a note based on its frontmatter "Project" field. Each project has a home folder, and can optionally have its own sub-rules (matched by file name, same as moving rules) to route into subfolders instead of the project root.',
	});

	const addButton = body.createEl("button", { cls: "amr-add-button" });
	setIcon(addButton.createSpan(), "plus");
	addButton.createSpan({ text: "Add project" });
	addButton.addEventListener("click", () => {
		plugin.settings.projectRules.push(new ProjectRule());
		display();
	});

	if (plugin.settings.projectRules.length === 0) {
		body.createEl("p", { cls: "amr-empty-state", text: "No projects yet - add one above to get started." });
		return;
	}

	const ruleList = body.createDiv({ cls: "amr-rule-list" });

	for (const project of plugin.settings.projectRules as ProjectRule[]) {
		const card = ruleList.createDiv({ cls: "amr-card amr-project-card" });
		if (isProjectIncomplete(project)) card.classList.add("is-invalid");
		const refreshValidity = () => card.classList.toggle("is-invalid", isProjectIncomplete(project));

		const header = card.createDiv({ cls: "amr-card-header" });
		const actions = header.createDiv({ cls: "amr-card-actions" });

		const advancedButton = actions.createEl("button", { cls: "amr-icon-button" });
		setIcon(advancedButton, "settings-2");
		setTooltip(advancedButton, "Match strategy & folder-note template");

		const duplicateButton = actions.createEl("button", { cls: "amr-icon-button" });
		setIcon(duplicateButton, "copy-plus");
		setTooltip(duplicateButton, "Duplicate project");
		duplicateButton.addEventListener("click", () => {
			plugin.settings.projectRules.push(
				new ProjectRule(project.projectName, project.folder, undefined, undefined, project.matchStrategy, project.templatePath),
			);
			display();
		});

		const deleteButton = actions.createEl("button", { cls: "amr-icon-button amr-icon-button-danger" });
		setIcon(deleteButton, "trash-2");
		setTooltip(deleteButton, "Delete project");
		deleteButton.addEventListener("click", () => {
			plugin.settings.projectRules = plugin.settings.projectRules.filter((p) => p !== project);
			display();
		});

		const fields = card.createDiv({ cls: "amr-card-fields" });

		const nameField = fields.createDiv({ cls: "amr-field" });
		nameField.createEl("label", { text: "Project name (matches frontmatter \"Project:\")", cls: "amr-field-label" });
		const nameInput = nameField.createEl("input", {
			value: project.projectName,
			cls: "rule_input",
			attr: { placeholder: "e.g. Website Redesign" },
		});
		nameInput.addEventListener("change", (e) => {
			project.projectName = (e.target as HTMLInputElement).value;
			refreshValidity();
			debouncedSave();
		});

		const folderField = fields.createDiv({ cls: "amr-field" });
		folderField.createEl("label", { text: "Project home folder", cls: "amr-field-label" });
		const folderInput = folderField.createEl("input", {
			value: project.folder,
			cls: "rule_input",
			attr: { placeholder: "e.g. Projects/Website Redesign" },
		});
		folderInput.addEventListener("change", (e) => {
			project.folder = (e.target as HTMLInputElement).value;
			refreshValidity();
			debouncedSave();
		});
		attachFolderSuggest(plugin.app, folderInput, (path) => {
			project.folder = path;
			refreshValidity();
			debouncedSave();
		});

		const invalidMsg = card.createDiv({ cls: "amr-invalid-msg" });
		invalidMsg.setText("Needs both a project name and a home folder to take effect.");

		const advancedRow = card.createDiv({ cls: "amr-advanced" });
		advancedRow.hidden = true;
		advancedButton.addEventListener("click", () => {
			advancedRow.hidden = !advancedRow.hidden;
		});
		renderAdvancedRuleOptions(advancedRow, project, debouncedSave);

		const subRulesDetails = card.createEl("details", { cls: "amr-subrules-details" });
		const subSummary = subRulesDetails.createEl("summary", { cls: "amr-subrules-summary" });
		subSummary.createSpan({ text: `Sub-rules (${project.rules.length})` });

		subRulesDetails.open = !project.collapsed;
		subRulesDetails.addEventListener("toggle", async () => {
			project.collapsed = !subRulesDetails.open;
			await plugin.saveData(plugin.settings);
		});

		const subBody = subRulesDetails.createDiv({ cls: "amr-section-body" });

		const addSubRuleButton = subBody.createEl("button", { cls: "amr-add-button amr-add-button-small" });
		setIcon(addSubRuleButton.createSpan(), "plus");
		addSubRuleButton.createSpan({ text: "Add sub-rule" });
		addSubRuleButton.addEventListener("click", () => {
			project.rules.push(new MovingRule());
			display();
		});

		if (project.rules.length > 0) {
			const previewBar = subBody.createDiv({ cls: "amr-preview" });
			previewBar.createEl("label", { text: "Try it: type a file name", cls: "amr-preview-label" });
			const previewInput = previewBar.createEl("input", {
				cls: "rule_input",
				attr: { placeholder: "e.g. Meeting notes.md" },
			});
			const previewResult = previewBar.createDiv({ cls: "amr-preview-result" });
			previewResult.setText("No sub-rule matches by default - the note goes straight into the project's home folder.");

			const subCardsByIndex: HTMLElement[] = [];
			const updatePreview = () => {
				for (const c of subCardsByIndex) c?.classList.remove("is-preview-match");
				const value = previewInput.value;
				if (value.trim() === "") {
					previewResult.className = "amr-preview-result";
					previewResult.setText("No sub-rule matches by default - the note goes straight into the project's home folder.");
					return;
				}
				const preview = previewMovingRuleMatch(
					value,
					project.rules,
					plugin.settings.fuzzyFolderMatching,
					plugin.settings.defaultMatchStrategy,
				);
				if (preview == null || project.rules[preview.matchedIndex]?.folder === "./") {
					previewResult.className = "amr-preview-result is-nomatch";
					previewResult.setText(`No sub-rule matches → moves to project root "${project.folder}".`);
					return;
				}
				subCardsByIndex[preview.matchedIndex]?.classList.add("is-preview-match");
				const finalPath = projectMatcherUtil.constructProjectDestinationPath(project, preview.computedPath);
				previewResult.className = "amr-preview-result is-match";
				previewResult.setText(
					`Matches sub-rule #${preview.matchedIndex + 1} → "${finalPath}" (${describeResolution(preview.resolution)})`,
				);
			};
			previewInput.addEventListener("input", updatePreview);

			const subRuleList = subBody.createDiv({ cls: "amr-rule-list" });

			project.rules.forEach((rule, subIndex) => {
				const subCard = subRuleList.createDiv({ cls: "amr-card amr-subcard" });
				subCardsByIndex[subIndex] = subCard;
				if (rule.regex === "" || rule.folder === "") subCard.classList.add("is-invalid");

				const subHeader = subCard.createDiv({ cls: "amr-card-header" });
				subHeader.createSpan({ cls: "amr-card-index", text: `#${subIndex + 1}` });
				const subActions = subHeader.createDiv({ cls: "amr-card-actions" });

				const subAdvancedButton = subActions.createEl("button", { cls: "amr-icon-button" });
				setIcon(subAdvancedButton, "settings-2");
				setTooltip(subAdvancedButton, "Match strategy & folder-note template");

				const subDuplicateButton = subActions.createEl("button", { cls: "amr-icon-button" });
				setIcon(subDuplicateButton, "copy-plus");
				setTooltip(subDuplicateButton, "Duplicate sub-rule");
				subDuplicateButton.addEventListener("click", () => {
					project.rules.push(new MovingRule(rule.regex, rule.folder, rule.matchStrategy, rule.templatePath));
					display();
				});

				const subDeleteButton = subActions.createEl("button", { cls: "amr-icon-button amr-icon-button-danger" });
				setIcon(subDeleteButton, "trash-2");
				setTooltip(subDeleteButton, "Delete sub-rule");
				subDeleteButton.addEventListener("click", () => {
					project.rules = project.rules.filter((r) => r !== rule);
					display();
				});

				const subFields = subCard.createDiv({ cls: "amr-card-fields" });

				const subMatchField = subFields.createDiv({ cls: "amr-field" });
				subMatchField.createEl("label", { text: "Match (string or regex)", cls: "amr-field-label" });
				const subMatchInput = subMatchField.createEl("input", {
					value: rule.regex,
					cls: "rule_input",
					attr: { placeholder: "e.g. Meeting" },
				});
				subMatchInput.addEventListener("change", (e) => {
					rule.regex = (e.target as HTMLInputElement).value;
					subCard.classList.toggle("is-invalid", rule.regex === "" || rule.folder === "");
					debouncedSave();
					updatePreview();
				});

				const subFolderField = subFields.createDiv({ cls: "amr-field" });
				subFolderField.createEl("label", {
					text: 'Sub-folder within project (or "./" for project root)',
					cls: "amr-field-label",
				});
				const subFolderInput = subFolderField.createEl("input", {
					value: rule.folder,
					cls: "rule_input",
					attr: { placeholder: "e.g. Meetings" },
				});
				subFolderInput.addEventListener("change", (e) => {
					rule.folder = (e.target as HTMLInputElement).value;
					subCard.classList.toggle("is-invalid", rule.regex === "" || rule.folder === "");
					debouncedSave();
					updatePreview();
				});

				const subInvalidMsg = subCard.createDiv({ cls: "amr-invalid-msg" });
				subInvalidMsg.setText("Needs both a match pattern and a sub-folder to take effect.");

				const subAdvancedRow = subCard.createDiv({ cls: "amr-advanced" });
				subAdvancedRow.hidden = true;
				subAdvancedButton.addEventListener("click", () => {
					subAdvancedRow.hidden = !subAdvancedRow.hidden;
				});
				renderAdvancedRuleOptions(subAdvancedRow, rule, debouncedSave);
			});
		}
	}
}
