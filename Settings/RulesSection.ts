import { Rule } from "Models/Rule";
import type AutoMoverPlugin from "main";
import { Setting, setIcon } from "obsidian";
import { renderRuleCard, renumberCardList, type RuleCardContext } from "./RuleCard";

export function renderRulesSection(containerEl: HTMLElement, plugin: AutoMoverPlugin, ctx: RuleCardContext): void {
	const section = containerEl.createDiv({ cls: "amr-section" });
	new Setting(section).setName("Rules").setHeading();
	section.createEl("p", {
		cls: "amr-section-desc",
		text: "Move a note when it matches a file name, a tag, or a frontmatter field. The first matching rule (top to bottom) wins. Give a rule sub-rules to route into a subfolder only when an extra condition also holds - e.g. a frontmatter rule for a project, with a tag sub-rule that sends \"meeting\"-tagged notes into that project's Meetings folder.",
	});

	const addButton = section.createEl("button", { cls: "amr-add-button" });
	setIcon(addButton.createSpan(), "plus");
	addButton.createSpan({ text: "Add rule" });

	const list = section.createDiv({ cls: "amr-rule-list" });

	let emptyState: HTMLElement | null = null;
	if (plugin.settings.rules.length === 0) {
		emptyState = list.createEl("p", { cls: "amr-empty-state", text: "No rules yet - add one above to get started." });
	}

	addButton.addEventListener("click", () => {
		emptyState?.remove();
		emptyState = null;
		const rule = new Rule();
		plugin.settings.rules.push(rule);
		renderRuleCard(list, rule, plugin.settings.rules, ctx);
		renumberCardList(list);
		ctx.onChange();
	});

	for (const rule of plugin.settings.rules) {
		renderRuleCard(list, rule, plugin.settings.rules, ctx);
	}
}
