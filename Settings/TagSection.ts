import { TagRule, type TagMatchMode } from "Models/TagRule";
import type AutoMoverPlugin from "main";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { describeResolution, previewTagRuleMatch } from "Utils/PreviewUtil";
import { setIcon, setTooltip } from "obsidian";
import { renderAdvancedRuleOptions } from "./AdvancedRuleOptions";

function isRuleIncomplete(rule: TagRule): boolean {
	return !rule.tags.some((tag) => tag !== "") || rule.folder === "";
}

export function tagSection(containerEl: HTMLElement, plugin: AutoMoverPlugin, display: () => void) {
	let saveTimeout: ReturnType<typeof setTimeout> | null = null;
	const debouncedSave = () => {
		if (saveTimeout) clearTimeout(saveTimeout);
		saveTimeout = setTimeout(() => {
			plugin.saveData(plugin.settings);
		}, 500);
	};

	const section = containerEl.createDiv({ cls: "amr-section" });
	const details = section.createEl("details", { cls: "amr-section-details" });
	details.createEl("summary", { text: "Tag rules", cls: ["setting-item-heading"] });

	details.open = !plugin.settings.collapseSections.tagRules;
	details.addEventListener("toggle", async () => {
		plugin.settings.collapseSections.tagRules = !details.open;
		await plugin.saveData(plugin.settings);
	});

	const body = details.createDiv({ cls: "amr-section-body" });
	body.createEl("p", {
		cls: "amr-section-desc",
		text: "Move a note based on the tags it has. A rule can require just one of several tags (\"Any\"), or all of them (\"All\"). The first matching rule wins.",
	});

	const addRuleButton = body.createEl("button", { cls: "amr-add-button" });
	setIcon(addRuleButton.createSpan(), "plus");
	addRuleButton.createSpan({ text: "Add tag rule" });
	addRuleButton.addEventListener("click", () => {
		plugin.settings.tagRules.push(new TagRule());
		display();
	});

	if (plugin.settings.tagRules.length === 0) {
		body.createEl("p", { cls: "amr-empty-state", text: "No tag rules yet - add one above to get started." });
		return;
	}

	const previewBar = body.createDiv({ cls: "amr-preview" });
	previewBar.createEl("label", { text: "Try it: type one or more tags (comma or space separated)", cls: "amr-preview-label" });
	const previewInput = previewBar.createEl("input", {
		cls: "rule_input",
		attr: { placeholder: "e.g. #urgent, #work" },
	});
	const previewResult = previewBar.createDiv({ cls: "amr-preview-result" });
	previewResult.setText("Type tags above to see which rule would match and where the note would go.");

	const cardsByIndex: HTMLElement[] = [];
	const updatePreview = () => {
		for (const card of cardsByIndex) card?.classList.remove("is-preview-match");
		const value = previewInput.value;
		if (value.trim() === "") {
			previewResult.className = "amr-preview-result";
			previewResult.setText("Type tags above to see which rule would match and where the note would go.");
			return;
		}
		const preview = previewTagRuleMatch(
			value,
			plugin.settings.tagRules,
			plugin.settings.fuzzyFolderMatching,
			plugin.settings.defaultMatchStrategy,
		);
		if (preview == null) {
			previewResult.className = "amr-preview-result is-nomatch";
			previewResult.setText("No rule matches those tags - this file would stay in place.");
			return;
		}
		cardsByIndex[preview.matchedIndex]?.classList.add("is-preview-match");
		previewResult.className = "amr-preview-result is-match";
		previewResult.setText(`Matches rule #${preview.matchedIndex + 1} → ${describeResolution(preview.resolution)}`);
	};
	previewInput.addEventListener("input", updatePreview);

	const ruleList = body.createDiv({ cls: "amr-rule-list" });

	plugin.settings.tagRules.forEach((rule, index) => {
		const card = ruleList.createDiv({ cls: "amr-card" });
		cardsByIndex[index] = card;
		if (isRuleIncomplete(rule)) card.classList.add("is-invalid");
		const refreshValidity = () => card.classList.toggle("is-invalid", isRuleIncomplete(rule));

		const header = card.createDiv({ cls: "amr-card-header" });
		header.createSpan({ cls: "amr-card-index", text: `#${index + 1}` });
		const actions = header.createDiv({ cls: "amr-card-actions" });

		const advancedButton = actions.createEl("button", { cls: "amr-icon-button" });
		setIcon(advancedButton, "settings-2");
		setTooltip(advancedButton, "Match strategy & folder-note template");

		const duplicateButton = actions.createEl("button", { cls: "amr-icon-button" });
		setIcon(duplicateButton, "copy-plus");
		setTooltip(duplicateButton, "Duplicate rule");
		duplicateButton.addEventListener("click", () => {
			plugin.settings.tagRules.push(
				new TagRule([...rule.tags], rule.matchMode, rule.folder, rule.matchStrategy, rule.templatePath),
			);
			display();
		});

		const deleteButton = actions.createEl("button", { cls: "amr-icon-button amr-icon-button-danger" });
		setIcon(deleteButton, "trash-2");
		setTooltip(deleteButton, "Delete rule");
		deleteButton.addEventListener("click", () => {
			plugin.settings.tagRules = plugin.settings.tagRules.filter((r) => r !== rule);
			display();
		});

		const fields = card.createDiv({ cls: "amr-card-fields" });

		const tagsField = fields.createDiv({ cls: "amr-field" });
		tagsField.createEl("label", { text: "Tag(s) - string or regex", cls: "amr-field-label" });
		const tagsColumn = tagsField.createDiv({ cls: "rule_tag_list" });
		rule.tags.forEach((tagPattern, tagIdx) => {
			const tagRow = tagsColumn.createDiv({ cls: "rule_tag_row" });
			const tagInput = tagRow.createEl("input", {
				value: tagPattern,
				cls: "rule_input",
				attr: { placeholder: "e.g. #areas/uu/course/(.+)" },
			});
			tagInput.addEventListener("change", (e) => {
				rule.tags[tagIdx] = (e.target as HTMLInputElement).value;
				refreshValidity();
				debouncedSave();
				updatePreview();
			});
			if (rule.tags.length > 1) {
				const removeTagButton = tagRow.createEl("button", { cls: "amr-icon-button amr-icon-button-danger" });
				setIcon(removeTagButton, "x");
				setTooltip(removeTagButton, "Remove this tag pattern");
				removeTagButton.addEventListener("click", () => {
					rule.tags.splice(tagIdx, 1);
					display();
				});
			}
		});
		const addTagPatternButton = tagsColumn.createEl("button", { cls: "amr-add-tag-button", text: "+ tag pattern" });
		addTagPatternButton.addEventListener("click", () => {
			rule.tags.push("");
			display();
		});

		const matchModeField = fields.createDiv({ cls: "amr-field amr-field-narrow" });
		matchModeField.createEl("label", { text: "Match mode", cls: "amr-field-label" });
		const matchModeSelect = matchModeField.createEl("select", { cls: "rule_input" });
		matchModeSelect.createEl("option", { text: "Any tag (OR)", value: "any" });
		matchModeSelect.createEl("option", { text: "All tags (AND)", value: "all" });
		matchModeSelect.value = rule.matchMode;
		matchModeSelect.onchange = (e) => {
			rule.matchMode = (e.target as HTMLSelectElement).value as TagMatchMode;
			debouncedSave();
			updatePreview();
		};

		const folderField = fields.createDiv({ cls: "amr-field" });
		folderField.createEl("label", { text: "Move to folder (can contain $1, $2, ...)", cls: "amr-field-label" });
		const folderInput = folderField.createEl("input", {
			value: rule.folder,
			cls: "rule_input",
			attr: { placeholder: "e.g. Courses/$1" },
		});
		folderInput.addEventListener("change", (e) => {
			rule.folder = (e.target as HTMLInputElement).value;
			refreshValidity();
			debouncedSave();
			updatePreview();
		});
		attachFolderSuggest(plugin.app, folderInput, (path) => {
			rule.folder = path;
			refreshValidity();
			debouncedSave();
			updatePreview();
		});

		const invalidMsg = card.createDiv({ cls: "amr-invalid-msg" });
		invalidMsg.setText("Needs at least one tag pattern and a destination folder to take effect.");

		const advancedRow = card.createDiv({ cls: "amr-advanced" });
		advancedRow.hidden = true;
		advancedButton.addEventListener("click", () => {
			advancedRow.hidden = !advancedRow.hidden;
		});
		renderAdvancedRuleOptions(advancedRow, rule, debouncedSave);
	});
}
