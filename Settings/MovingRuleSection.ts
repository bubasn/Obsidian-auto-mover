import AutoMoverPlugin from "main";
import { MovingRule } from "Models/MovingRule";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { describeResolution, previewMovingRuleMatch } from "Utils/PreviewUtil";
import { setIcon, setTooltip } from "obsidian";
import { renderAdvancedRuleOptions } from "./AdvancedRuleOptions";

function isRuleIncomplete(rule: MovingRule): boolean {
	return rule.regex === "" || rule.folder === "";
}

export default function movingRuleSection(containerEl: HTMLElement, plugin: AutoMoverPlugin, display: () => void) {
	let saveTimeout: ReturnType<typeof setTimeout> | null = null;
	const debouncedSave = () => {
		if (saveTimeout) clearTimeout(saveTimeout);
		saveTimeout = setTimeout(() => {
			plugin.saveData(plugin.settings);
		}, 500);
	};

	const section = containerEl.createDiv({ cls: "amr-section" });
	const details = section.createEl("details", { cls: "amr-section-details" });
	details.createEl("summary", { text: "Moving rules", cls: ["setting-item-heading"] });

	details.open = !plugin.settings.collapseSections.movingRules;
	details.addEventListener("toggle", async () => {
		plugin.settings.collapseSections.movingRules = !details.open;
		await plugin.saveData(plugin.settings);
	});

	const body = details.createDiv({ cls: "amr-section-body" });
	body.createEl("p", {
		cls: "amr-section-desc",
		text: "Move a note based on its file name. The first matching rule wins - rules below are only tried if every rule above it doesn't match.",
	});

	const addRuleButton = body.createEl("button", { cls: "amr-add-button" });
	setIcon(addRuleButton.createSpan(), "plus");
	addRuleButton.createSpan({ text: "Add moving rule" });
	addRuleButton.addEventListener("click", () => {
		plugin.settings.movingRules.push(new MovingRule());
		display();
	});

	if (plugin.settings.movingRules.length === 0) {
		body.createEl("p", { cls: "amr-empty-state", text: "No moving rules yet - add one above to get started." });
		return;
	}

	const previewBar = body.createDiv({ cls: "amr-preview" });
	previewBar.createEl("label", { text: "Try it: type a file name", cls: "amr-preview-label" });
	const previewInput = previewBar.createEl("input", {
		cls: "rule_input",
		attr: { placeholder: "e.g. Scroll 42.md" },
	});
	const previewResult = previewBar.createDiv({ cls: "amr-preview-result" });
	previewResult.setText("Type a file name above to see which rule would match and where it would go.");

	const cardsByIndex: HTMLElement[] = [];
	const updatePreview = () => {
		for (const card of cardsByIndex) card?.classList.remove("is-preview-match");
		const value = previewInput.value;
		if (value.trim() === "") {
			previewResult.className = "amr-preview-result";
			previewResult.setText("Type a file name above to see which rule would match and where it would go.");
			return;
		}
		const preview = previewMovingRuleMatch(
			value,
			plugin.settings.movingRules,
			plugin.settings.fuzzyFolderMatching,
			plugin.settings.defaultMatchStrategy,
		);
		if (preview == null) {
			previewResult.className = "amr-preview-result is-nomatch";
			previewResult.setText("No rule matches - this file would stay in place.");
			return;
		}
		cardsByIndex[preview.matchedIndex]?.classList.add("is-preview-match");
		previewResult.className = "amr-preview-result is-match";
		previewResult.setText(`Matches rule #${preview.matchedIndex + 1} → ${describeResolution(preview.resolution)}`);
	};
	previewInput.addEventListener("input", updatePreview);

	const ruleList = body.createDiv({ cls: "amr-rule-list" });

	plugin.settings.movingRules.forEach((rule, index) => {
		const card = ruleList.createDiv({ cls: "amr-card" });
		cardsByIndex[index] = card;
		if (isRuleIncomplete(rule)) card.classList.add("is-invalid");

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
			plugin.settings.movingRules.push(new MovingRule(rule.regex, rule.folder, rule.matchStrategy, rule.templatePath));
			display();
		});

		const deleteButton = actions.createEl("button", { cls: "amr-icon-button amr-icon-button-danger" });
		setIcon(deleteButton, "trash-2");
		setTooltip(deleteButton, "Delete rule");
		deleteButton.addEventListener("click", () => {
			plugin.settings.movingRules = plugin.settings.movingRules.filter((r) => r !== rule);
			display();
		});

		const fields = card.createDiv({ cls: "amr-card-fields" });

		const matchField = fields.createDiv({ cls: "amr-field" });
		matchField.createEl("label", { text: "Match (string or regex)", cls: "amr-field-label" });
		const matchInput = matchField.createEl("input", {
			value: rule.regex,
			cls: "rule_input",
			attr: { placeholder: "e.g. Scroll (\\d+)" },
		});
		matchInput.addEventListener("change", (e) => {
			rule.regex = (e.target as HTMLInputElement).value;
			card.classList.toggle("is-invalid", isRuleIncomplete(rule));
			debouncedSave();
			updatePreview();
		});

		const folderField = fields.createDiv({ cls: "amr-field" });
		folderField.createEl("label", { text: "Move to folder (can contain $1, $2, ...)", cls: "amr-field-label" });
		const folderInput = folderField.createEl("input", {
			value: rule.folder,
			cls: "rule_input",
			attr: { placeholder: "e.g. Scrolls/$1" },
		});
		folderInput.addEventListener("change", (e) => {
			rule.folder = (e.target as HTMLInputElement).value;
			card.classList.toggle("is-invalid", isRuleIncomplete(rule));
			debouncedSave();
			updatePreview();
		});
		attachFolderSuggest(plugin.app, folderInput, (path) => {
			rule.folder = path;
			card.classList.toggle("is-invalid", isRuleIncomplete(rule));
			debouncedSave();
			updatePreview();
		});

		const invalidMsg = card.createDiv({ cls: "amr-invalid-msg" });
		invalidMsg.setText("Needs both a match pattern and a destination folder to take effect.");

		const advancedRow = card.createDiv({ cls: "amr-advanced" });
		advancedRow.hidden = true;
		advancedButton.addEventListener("click", () => {
			advancedRow.hidden = !advancedRow.hidden;
		});
		renderAdvancedRuleOptions(advancedRow, rule, debouncedSave);
	});
}
