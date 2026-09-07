import { isMatcherIncomplete } from "Models/Matcher";
import { Rule } from "Models/Rule";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { setIcon, setTooltip, type App } from "obsidian";
import { renderAdvancedRuleOptions } from "./AdvancedRuleOptions";
import { renderMatchTypeSelect, renderMatcherValueFields } from "./MatcherFields";

export interface RuleCardContext {
	app: App;
	/** Persist + refresh the global preview. Called after any edit anywhere in the card (or a descendant sub-rule card). */
	onChange: () => void;
	registerCard: (rule: Rule, el: HTMLElement) => void;
	unregisterCard: (rule: Rule) => void;
}

function isRuleIncomplete(rule: Rule): boolean {
	return isMatcherIncomplete(rule) || rule.folder === "";
}

/** Re-labels "#1", "#2", ... on the direct-child rule cards of `listEl` - called after any add/duplicate/delete so order still reads correctly without rebuilding any card. */
export function renumberCardList(listEl: HTMLElement): void {
	const indexEls = listEl.querySelectorAll(":scope > .amr-card > .amr-card-header > .amr-card-index");
	indexEls.forEach((el, i) => {
		el.textContent = `#${i + 1}`;
	});
}

/**
 * Renders one rule card into `listEl` and returns its element. Works identically for
 * a top-level rule and for a sub-rule (nested arbitrarily deep) - `siblings` is
 * whichever array (`settings.rules`, or some ancestor's `subRules`) this rule
 * actually lives in, so duplicate/delete can splice the right array without the
 * caller needing to know how deep we are.
 *
 * Deliberately never calls a page-level re-render: add/duplicate/delete only ever
 * append or remove *this* card (or a sub-rule card several levels down), so the
 * settings tab's scroll position is never disturbed by editing a rule.
 */
export function renderRuleCard(listEl: HTMLElement, rule: Rule, siblings: Rule[], ctx: RuleCardContext): HTMLElement {
	const card = listEl.createDiv({ cls: "amr-card" });
	ctx.registerCard(rule, card);
	if (isRuleIncomplete(rule)) card.classList.add("is-invalid");
	const refreshValidity = () => card.classList.toggle("is-invalid", isRuleIncomplete(rule));
	const onFieldChange = () => {
		refreshValidity();
		ctx.onChange();
	};

	const header = card.createDiv({ cls: "amr-card-header" });
	header.createSpan({ cls: "amr-card-index" });
	const actions = header.createDiv({ cls: "amr-card-actions" });

	const advancedButton = actions.createEl("button", { cls: "amr-icon-button" });
	setIcon(advancedButton, "settings-2");
	setTooltip(advancedButton, "Match strategy & folder-note template");

	const duplicateButton = actions.createEl("button", { cls: "amr-icon-button" });
	setIcon(duplicateButton, "copy-plus");
	setTooltip(duplicateButton, "Duplicate rule");
	duplicateButton.addEventListener("click", () => {
		const clone: Rule = Object.assign(new Rule(), JSON.parse(JSON.stringify(rule)));
		reviveSubRules(clone);
		siblings.push(clone);
		renderRuleCard(listEl, clone, siblings, ctx);
		renumberCardList(listEl);
		ctx.onChange();
	});

	const deleteButton = actions.createEl("button", { cls: "amr-icon-button amr-icon-button-danger" });
	setIcon(deleteButton, "trash-2");
	setTooltip(deleteButton, "Delete rule");
	deleteButton.addEventListener("click", () => {
		const idx = siblings.indexOf(rule);
		if (idx !== -1) siblings.splice(idx, 1);
		ctx.unregisterCard(rule);
		card.remove();
		renumberCardList(listEl);
		ctx.onChange();
	});

	const fields = card.createDiv({ cls: "amr-card-fields" });
	renderMatchTypeSelect(
		fields,
		rule,
		() => {
			renderMatcherValueFields(valueFieldsContainer, rule, matcherFieldOptions);
		},
		onFieldChange,
	);

	const valueFieldsContainer = fields.createDiv({ cls: "amr-matcher-fields" });
	const matcherFieldOptions = {
		app: ctx.app,
		fileNameLabel: "File name",
		fileNamePlaceholder: "e.g. Scroll (\\d+)",
		onChange: onFieldChange,
	};
	renderMatcherValueFields(valueFieldsContainer, rule, matcherFieldOptions);

	const folderField = fields.createDiv({ cls: "amr-field" });
	folderField.createEl("label", { text: "Move to folder (can contain $1, $2, ...)", cls: "amr-field-label" });
	const folderInput = folderField.createEl("input", {
		value: rule.folder,
		cls: "rule_input",
		attr: { placeholder: "e.g. Scrolls/$1" },
	});
	folderInput.addEventListener("change", (e) => {
		rule.folder = (e.target as HTMLInputElement).value;
		onFieldChange();
	});
	attachFolderSuggest(ctx.app, folderInput, (path) => {
		rule.folder = path;
		onFieldChange();
	});

	const invalidMsg = card.createDiv({ cls: "amr-invalid-msg" });
	invalidMsg.setText("Needs a complete match condition and a destination folder to take effect.");

	const advancedRow = card.createDiv({ cls: "amr-advanced" });
	advancedRow.hidden = true;
	advancedButton.addEventListener("click", () => {
		advancedRow.hidden = !advancedRow.hidden;
	});
	renderAdvancedRuleOptions(advancedRow, ctx.app, rule, onFieldChange);

	const subSection = card.createDiv({ cls: "amr-subrules" });
	const subToggle = subSection.createEl("button", { cls: "amr-subrules-toggle" });
	const subToggleLabel = subToggle.createSpan();
	const setSubToggleLabel = () => {
		const count = rule.subRules.length;
		const chevron = count > 0 ? (rule.collapsed ? "▶" : "▼") : "+";
		subToggleLabel.setText(`${chevron} Sub-rule${count === 1 ? "" : "s"} (${count})`);
	};
	setSubToggleLabel();
	setTooltip(
		subToggle,
		"A sub-rule only applies once this rule has already matched, and routes into a folder within this rule's destination.",
	);

	const subBody = subSection.createDiv({ cls: "amr-subrules-body" });
	subBody.hidden = rule.collapsed;

	const subList = subBody.createDiv({ cls: "amr-rule-list" });
	for (const sub of rule.subRules) {
		renderRuleCard(subList, sub, rule.subRules, ctx);
	}
	renumberCardList(subList);

	const addSubRuleButton = subBody.createEl("button", { cls: "amr-add-button amr-add-button-small" });
	setIcon(addSubRuleButton.createSpan(), "plus");
	addSubRuleButton.createSpan({ text: "Add sub-rule" });
	addSubRuleButton.addEventListener("click", () => {
		const newSub = new Rule();
		rule.subRules.push(newSub);
		rule.collapsed = false;
		subBody.hidden = false;
		setSubToggleLabel();
		renderRuleCard(subList, newSub, rule.subRules, ctx);
		renumberCardList(subList);
		ctx.onChange();
	});

	subToggle.addEventListener("click", () => {
		rule.collapsed = !rule.collapsed;
		subBody.hidden = rule.collapsed;
		setSubToggleLabel();
		ctx.onChange();
	});

	renumberCardList(listEl);
	return card;
}

/** JSON round-tripping a Rule loses the class prototype on every nested sub-rule too - restore it recursively so `instanceof Rule` and default field values keep working on the clone. */
function reviveSubRules(rule: Rule): void {
	rule.subRules = rule.subRules.map((sub) => {
		const revived = Object.assign(new Rule(), sub);
		reviveSubRules(revived);
		return revived;
	});
}
