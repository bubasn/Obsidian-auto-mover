import { MATCH_STRATEGIES, MATCH_STRATEGY_LABELS, type MatchStrategy } from "Models/MatchStrategy";
import { attachFileSuggest } from "Utils/FileSuggest";
import type { App } from "obsidian";

interface AdvancedRuleOptionsTarget {
	matchStrategy?: MatchStrategy;
	autoCreateFolders?: boolean;
	templatePath?: string;
}

/**
 * Renders the "advanced" per-rule options: an optional fuzzy-folder-match strategy
 * override, and an optional folder-note template applied when this rule causes a
 * brand-new folder to be created. The caller owns the toggle button and the
 * container's visibility - this just fills the container with the fields.
 */
export function renderAdvancedRuleOptions(
	container: HTMLElement,
	app: App,
	rule: AdvancedRuleOptionsTarget,
	onChange: () => void,
	templatesFolder?: string,
): void {
	const strategyField = container.createDiv({ cls: "amr-field amr-field-advanced" });
	strategyField.createEl("label", { text: "Folder match strategy", cls: "amr-field-label" });
	const strategySelect = strategyField.createEl("select", { cls: "rule_input" });
	strategySelect.createEl("option", { text: "(use global default)", value: "" });
	for (const strategy of MATCH_STRATEGIES) {
		strategySelect.createEl("option", { text: MATCH_STRATEGY_LABELS[strategy], value: strategy });
	}
	strategySelect.value = rule.matchStrategy ?? "";
	strategySelect.onchange = (e) => {
		const value = (e.target as HTMLSelectElement).value;
		rule.matchStrategy = value === "" ? undefined : (value as MatchStrategy);
		onChange();
	};

	const autoCreateField = container.createDiv({ cls: "amr-field amr-field-advanced" });
	autoCreateField.createEl("label", { text: "Auto-create missing folders", cls: "amr-field-label" });
	const autoCreateSelect = autoCreateField.createEl("select", { cls: "rule_input" });
	autoCreateSelect.createEl("option", { text: "(use global default)", value: "" });
	autoCreateSelect.createEl("option", { text: "On - create the folder if it's missing", value: "on" });
	autoCreateSelect.createEl("option", { text: "Off - skip the move if it's missing", value: "off" });
	autoCreateSelect.value = rule.autoCreateFolders == null ? "" : rule.autoCreateFolders ? "on" : "off";
	autoCreateSelect.onchange = (e) => {
		const value = (e.target as HTMLSelectElement).value;
		rule.autoCreateFolders = value === "" ? undefined : value === "on";
		onChange();
	};

	const templateField = container.createDiv({ cls: "amr-field amr-field-advanced" });
	templateField.createEl("label", { text: "Folder-note template (new folders only)", cls: "amr-field-label" });
	const templateInput = templateField.createEl("input", {
		value: rule.templatePath ?? "",
		cls: "rule_input",
		attr: { placeholder: templatesFolder ? `${templatesFolder}/Course Overview.md` : "Templates/Course Overview.md" },
	});
	templateInput.addEventListener("change", (e) => {
		rule.templatePath = (e.target as HTMLInputElement).value || undefined;
		onChange();
	});
	attachFileSuggest(
		app,
		templateInput,
		(path) => {
			rule.templatePath = path || undefined;
			onChange();
		},
		{ restrictToFolder: templatesFolder },
	);
	if (templatesFolder) {
		templateField.createEl("span", { cls: "amr-field-hint", text: `Only showing files inside "${templatesFolder}".` });
	}
}
