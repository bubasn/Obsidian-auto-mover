import { MATCH_STRATEGIES, MATCH_STRATEGY_LABELS, type MatchStrategy } from "Models/MatchStrategy";
import { attachFileSuggest } from "Utils/FileSuggest";
import type { App } from "obsidian";

interface AdvancedRuleOptionsTarget {
	matchStrategy?: MatchStrategy;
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

	const templateField = container.createDiv({ cls: "amr-field amr-field-advanced" });
	templateField.createEl("label", { text: "Folder-note template (new folders only)", cls: "amr-field-label" });
	const templateInput = templateField.createEl("input", {
		value: rule.templatePath ?? "",
		cls: "rule_input",
		attr: { placeholder: "Templates/Course Overview.md" },
	});
	templateInput.addEventListener("change", (e) => {
		rule.templatePath = (e.target as HTMLInputElement).value || undefined;
		onChange();
	});
	attachFileSuggest(app, templateInput, (path) => {
		rule.templatePath = path || undefined;
		onChange();
	});
}
