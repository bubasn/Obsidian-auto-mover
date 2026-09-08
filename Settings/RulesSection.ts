import { defaultPatternBuilder, defaultTagBuilder } from "Models/Matcher";
import { Rule } from "Models/Rule";
import type AutoMoverPlugin from "main";
import { Setting, setIcon } from "obsidian";
import { renderRuleCard, renumberCardList, setAllCardsCollapsed, type RuleCardContext } from "./RuleCard";

export interface RulesSectionHandle {
	updateCount: () => void;
}

export function renderRulesSection(containerEl: HTMLElement, plugin: AutoMoverPlugin, ctx: RuleCardContext): RulesSectionHandle {
	const section = containerEl.createDiv({ cls: "amr-section" });
	const sectionHeader = section.createDiv({ cls: "amr-section-header" });
	const heading = new Setting(sectionHeader).setName("Rules").setHeading();
	const updateCount = () => {
		const total = plugin.settings.rules.length;
		const disabled = plugin.settings.rules.filter((r) => r.enabled === false).length;
		heading.setName(`Rules (${total}${disabled > 0 ? `, ${disabled} disabled` : ""})`);
	};
	updateCount();
	const collapseAllButton = sectionHeader.createEl("button", { cls: "amr-collapse-all-button", text: "Collapse all" });
	const expandAllButton = sectionHeader.createEl("button", { cls: "amr-collapse-all-button", text: "Expand all" });
	collapseAllButton.addEventListener("click", () => setAllCardsCollapsed(list, true));
	expandAllButton.addEventListener("click", () => setAllCardsCollapsed(list, false));

	section.createEl("p", {
		cls: "amr-section-desc",
		text: "Move a note when it matches a file name, a tag, or a frontmatter field. The first matching rule (top to bottom) wins. Give a rule sub-rules to route into a subfolder only when an extra condition also holds - e.g. a frontmatter rule for a project, with a tag sub-rule that sends \"meeting\"-tagged notes into that project's Meetings folder.",
	});

	function createAddButton(): HTMLButtonElement {
		const button = section.createEl("button", { cls: "amr-add-button" });
		setIcon(button.createSpan(), "plus");
		button.createSpan({ text: "Add rule" });
		return button;
	}

	// A top button (found immediately on opening the section) and a bottom one (so
	// adding another rule once the list is already long doesn't mean scrolling back up
	// to the top every time) - both just append to `list`, so a new card always lands
	// right above whichever button was clicked.
	const topAddButton = createAddButton();

	const list = section.createDiv({ cls: "amr-rule-list" });

	let emptyState: HTMLElement | null = null;
	if (plugin.settings.rules.length === 0) {
		emptyState = list.createEl("p", { cls: "amr-empty-state", text: "No rules yet - add one above to get started." });
	}

	const bottomAddButton = createAddButton();

	const addRule = () => {
		emptyState?.remove();
		emptyState = null;
		const rule = new Rule();
		rule.patternBuilder = defaultPatternBuilder();
		rule.tagBuilders = [defaultTagBuilder()];
		rule.folderBuilder = { base: "", subfolder: false };
		plugin.settings.rules.push(rule);
		renderRuleCard(list, rule, plugin.settings.rules, ctx);
		renumberCardList(list);
		ctx.onChange();
	};
	topAddButton.addEventListener("click", addRule);
	bottomAddButton.addEventListener("click", addRule);

	for (const rule of plugin.settings.rules) {
		renderRuleCard(list, rule, plugin.settings.rules, ctx);
	}

	return { updateCount };
}
