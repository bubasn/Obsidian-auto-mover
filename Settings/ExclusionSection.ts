import { ExclusionRule } from "Models/ExclusionRule";
import type AutoMoverPlugin from "main";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { setIcon, setTooltip } from "obsidian";

export function exclusionSection(containerEl: HTMLElement, plugin: AutoMoverPlugin, display: () => void) {
	let saveTimeout: ReturnType<typeof setTimeout> | null = null;
	const debouncedSave = () => {
		if (saveTimeout) clearTimeout(saveTimeout);
		saveTimeout = setTimeout(() => {
			plugin.saveData(plugin.settings);
		}, 500);
	};

	const section = containerEl.createDiv({ cls: "amr-section" });
	const details = section.createEl("details", { cls: "amr-section-details" });
	details.createEl("summary", { text: "Exclusion rules", cls: ["setting-item-heading"] });

	details.open = !plugin.settings.collapseSections.exclusionRules;
	details.addEventListener("toggle", async () => {
		plugin.settings.collapseSections.exclusionRules = !details.open;
		await plugin.saveData(plugin.settings);
	});

	const body = details.createDiv({ cls: "amr-section-body" });
	body.createEl("p", {
		cls: "amr-section-desc",
		text: "Files whose path matches any of these patterns are never moved or considered by any rule above, no matter what. Pick a folder to exclude it entirely, or type your own regex.",
	});

	const addButton = body.createEl("button", { cls: "amr-add-button" });
	setIcon(addButton.createSpan(), "plus");
	addButton.createSpan({ text: "Add exclusion" });
	addButton.addEventListener("click", () => {
		plugin.settings.exclusionRules.push(new ExclusionRule());
		display();
	});

	if (plugin.settings.exclusionRules.length === 0) {
		body.createEl("p", { cls: "amr-empty-state", text: "No exclusions - every file is eligible to be moved." });
		return;
	}

	const ruleList = body.createDiv({ cls: "amr-rule-list" });

	for (const exclusion of plugin.settings.exclusionRules) {
		const card = ruleList.createDiv({ cls: "amr-card" });
		if (exclusion.regex === "") card.classList.add("is-invalid");

		const header = card.createDiv({ cls: "amr-card-header" });
		const actions = header.createDiv({ cls: "amr-card-actions" });

		const duplicateButton = actions.createEl("button", { cls: "amr-icon-button" });
		setIcon(duplicateButton, "copy-plus");
		setTooltip(duplicateButton, "Duplicate exclusion");
		duplicateButton.addEventListener("click", () => {
			plugin.settings.exclusionRules.push(new ExclusionRule(exclusion.regex));
			display();
		});

		const deleteButton = actions.createEl("button", { cls: "amr-icon-button amr-icon-button-danger" });
		setIcon(deleteButton, "trash-2");
		setTooltip(deleteButton, "Delete exclusion");
		deleteButton.addEventListener("click", () => {
			plugin.settings.exclusionRules = plugin.settings.exclusionRules.filter((r) => r !== exclusion);
			display();
		});

		const fields = card.createDiv({ cls: "amr-card-fields" });
		const field = fields.createDiv({ cls: "amr-field" });
		field.createEl("label", { text: "Excluded folder or file path pattern", cls: "amr-field-label" });
		const input = field.createEl("input", {
			value: exclusion.regex,
			cls: "rule_input",
			attr: { placeholder: "e.g. Templates/ or a regex like ^Archive/" },
		});
		input.addEventListener("change", (e) => {
			exclusion.regex = (e.target as HTMLInputElement).value;
			card.classList.toggle("is-invalid", exclusion.regex === "");
			debouncedSave();
		});
		attachFolderSuggest(plugin.app, input, (path) => {
			exclusion.regex = path;
			card.classList.toggle("is-invalid", exclusion.regex === "");
			debouncedSave();
		});

		const invalidMsg = card.createDiv({ cls: "amr-invalid-msg" });
		invalidMsg.setText("Empty pattern excludes nothing.");
	}
}
