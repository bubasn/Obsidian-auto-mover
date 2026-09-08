import { defaultPatternBuilder, defaultTagBuilder, isMatcherIncomplete } from "Models/Matcher";
import { Rule } from "Models/Rule";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { describeRuleTree } from "Utils/RuleSummaryUtil";
import { setIcon, setTooltip, type App, TFolder } from "obsidian";
import { renderAdvancedRuleOptions } from "./AdvancedRuleOptions";
import { renderMatchTypeSelect, renderMatcherValueFields } from "./MatcherFields";

export interface RuleCardContext {
	app: App;
	/** Persist + refresh the global preview. Called after any edit anywhere in the card (or a descendant sub-rule card). */
	onChange: () => void;
	registerCard: (rule: Rule, el: HTMLElement) => void;
	unregisterCard: (rule: Rule) => void;
	/** Restricts the folder-note template picker to this folder, if set - see the "Templates folder" global setting. */
	templatesFolder?: string;
	/** The global "create missing folders" default, used only to phrase the folder field's live status line - a rule's own `autoCreateFolders` still wins when set. */
	autoCreateFoldersDefault: boolean;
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
 * Sets the collapsed state of every direct-child rule card of `listEl` (top level
 * only - a sub-rule card several levels down is reached by first expanding its own
 * ancestors, same as it always was). Used by the section-level "Collapse all"/"Expand
 * all" buttons.
 */
export function setAllCardsCollapsed(listEl: HTMLElement, collapsed: boolean): void {
	const cards = listEl.querySelectorAll(":scope > .amr-card");
	cards.forEach((card) => (card as AmrCardEl).amrSetCollapsed?.(collapsed));
}

/** A rule/exclusion card element also carries a direct hook to change its own collapsed state - used by "Collapse all"/"Expand all" without needing a separate registry. */
interface AmrCardEl extends HTMLElement {
	amrSetCollapsed?: (collapsed: boolean) => void;
}

function folderExists(app: App, path: string): boolean {
	if (path === "" || path === "/") return true;
	return app.vault.getAbstractFileByPath(path) instanceof TFolder;
}

function effectiveAutoCreateFolders(rule: Rule, ctx: RuleCardContext): boolean {
	return rule.autoCreateFolders ?? ctx.autoCreateFoldersDefault;
}

function joinFolderSubpath(base: string): string {
	const trimmed = base.replace(/\/+$/, "");
	return trimmed === "" ? "$1" : `${trimmed}/$1`;
}

function renderModeSwitchLink(container: HTMLElement, text: string, onSwitch: () => void): void {
	const link = container.createEl("span", { cls: "amr-mode-link", text });
	link.addEventListener("click", onSwitch);
}

/**
 * Renders the "Move to folder" field: the base-folder + "route into a subfolder"
 * checkbox builder when `rule.folderBuilder` is set, or a plain "$1/$2" text field
 * once raw mode is active (by explicit switch, or because the typed base contains a
 * literal "$" - the unambiguous signal that a manual placeholder is intended). Also
 * renders a live status line about whether the destination folder exists yet, and
 * whether it would be created or skipped given the effective auto-create setting.
 * Returns a function to refresh just that status line, since it also depends on the
 * match strategy / auto-create override fields in the advanced options below it.
 */
function renderFolderField(container: HTMLElement, rule: Rule, ctx: RuleCardContext, onFieldChange: () => void, rerender: () => void): () => void {
	container.empty();
	container.createEl("label", {
		text: rule.folderBuilder ? "Move to folder" : "Move to folder (can contain $1, $2, ...)",
		cls: "amr-field-label",
	});

	const statusEl = container.createDiv({ cls: "amr-field-hint" });
	statusEl.hidden = true;

	const updateStatus = () => {
		const autoCreate = effectiveAutoCreateFolders(rule, ctx);
		let message = "";
		if (rule.folderBuilder) {
			const { base, subfolder } = rule.folderBuilder;
			if (base !== "") {
				if (!folderExists(ctx.app, base)) {
					message = autoCreate
						? `"${base}" doesn't exist yet - it will be created.`
						: `"${base}" doesn't exist - moves here will be skipped until it does (auto-create is off).`;
				} else if (subfolder) {
					message = autoCreate
						? `Subfolders of "${base}" will be created as needed, named after each match.`
						: `New subfolders won't be created under "${base}" - notes will be skipped unless a matching one already exists (auto-create is off).`;
				}
			}
		} else if (rule.folder !== "") {
			// Raw mode: only the part before the first "$" placeholder is known statically -
			// the rest depends on whichever note is actually being matched.
			const staticPart = rule.folder.split("$")[0].replace(/\/+$/, "");
			if (staticPart !== "" && !folderExists(ctx.app, staticPart)) {
				message = autoCreate
					? `"${staticPart}" doesn't exist yet - it (and any subfolders) will be created.`
					: `"${staticPart}" doesn't exist - moves here will be skipped until it does (auto-create is off).`;
			}
		}
		statusEl.setText(message);
		statusEl.hidden = message === "";
	};

	if (rule.folderBuilder) {
		const builder = rule.folderBuilder;
		const row = container.createDiv({ cls: "amr-simple-builder-row" });
		const baseInput = row.createEl("input", {
			value: builder.base,
			cls: "rule_input",
			attr: { placeholder: "e.g. 50 - Projects/Uppsala Universitet" },
		});
		const subfolderLabel = row.createEl("label", { cls: "amr-checkbox-label" });
		const subfolderCheckbox = subfolderLabel.createEl("input", { type: "checkbox" });
		subfolderCheckbox.checked = builder.subfolder;
		subfolderLabel.createSpan({ text: "Route into a subfolder named after the match" });

		const commit = () => {
			builder.base = baseInput.value;
			builder.subfolder = subfolderCheckbox.checked;
			rule.folder = builder.subfolder ? joinFolderSubpath(builder.base) : builder.base;
			onFieldChange();
		};
		baseInput.addEventListener("change", () => {
			if (baseInput.value.includes("$")) {
				rule.folderBuilder = undefined;
				rule.folder = baseInput.value;
				onFieldChange();
				rerender();
				return;
			}
			commit();
		});
		subfolderCheckbox.addEventListener("change", commit);
		attachFolderSuggest(ctx.app, baseInput, (path) => {
			baseInput.value = path;
			commit();
		});
		renderModeSwitchLink(container, "Type the folder (and $1/$2) directly instead", () => {
			rule.folderBuilder = undefined;
			rerender();
		});
	} else {
		const folderInput = container.createEl("input", {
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
		renderModeSwitchLink(container, "Use simple builder instead", () => {
			rule.folderBuilder = { base: "", subfolder: false };
			rule.folder = "";
			onFieldChange();
			rerender();
		});
	}

	updateStatus();
	return updateStatus;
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
	const card = listEl.createDiv({ cls: "amr-card" }) as AmrCardEl;
	ctx.registerCard(rule, card);
	if (isRuleIncomplete(rule)) card.classList.add("is-invalid");
	const refreshValidity = () => card.classList.toggle("is-invalid", isRuleIncomplete(rule));
	// Set once the folder field is rendered below - the advanced options (match strategy,
	// auto-create override) live in the same onFieldChange chain, so this also refreshes
	// whenever one of those changes, not only when the folder field itself does.
	let updateFolderStatus = () => {};
	const onFieldChange = () => {
		refreshValidity();
		updateFolderStatus();
		ctx.onChange();
	};

	const header = card.createDiv({ cls: "amr-card-header" });

	const collapseToggle = header.createEl("button", { cls: "amr-icon-button amr-collapse-toggle" });
	setTooltip(collapseToggle, "Collapse/expand this rule");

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

	// Everything below the header that isn't the collapsed-summary banner - hidden as
	// one block while the card is collapsed, shown as one block otherwise.
	const body = card.createDiv({ cls: "amr-card-body" });

	// Shown only while collapsed - a plain-language overview of this rule (and its
	// sub-rules) so several collapsed cards in a row still read as a full picture of
	// how notes get routed, without needing to expand each one.
	const summary = card.createDiv({ cls: "amr-card-summary" });
	const renderSummary = () => {
		summary.empty();
		for (const line of describeRuleTree(rule)) {
			const lineEl = summary.createDiv({
				cls: "amr-card-summary-line",
				text: `${line.depth > 0 ? "↳ " : ""}${line.text}`,
			});
			if (line.depth > 0) lineEl.style.paddingLeft = `${line.depth * 1.2}em`;
		}
	};

	const applyCollapsed = (collapsed: boolean) => {
		rule.cardCollapsed = collapsed;
		body.hidden = collapsed;
		summary.hidden = !collapsed;
		setIcon(collapseToggle, collapsed ? "chevron-right" : "chevron-down");
		if (collapsed) renderSummary();
	};
	card.amrSetCollapsed = (collapsed: boolean) => {
		applyCollapsed(collapsed);
		ctx.onChange();
	};
	collapseToggle.addEventListener("click", () => card.amrSetCollapsed?.(!rule.cardCollapsed));
	applyCollapsed(rule.cardCollapsed);

	const fields = body.createDiv({ cls: "amr-card-fields" });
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
		fileNameSimplePlaceholder: "e.g. Scroll",
		onChange: onFieldChange,
	};
	renderMatcherValueFields(valueFieldsContainer, rule, matcherFieldOptions);

	const folderField = fields.createDiv({ cls: "amr-field" });
	const rerenderFolderField = () => {
		updateFolderStatus = renderFolderField(folderField, rule, ctx, onFieldChange, rerenderFolderField);
	};
	rerenderFolderField();

	const invalidMsg = body.createDiv({ cls: "amr-invalid-msg" });
	invalidMsg.setText("Needs a complete match condition and a destination folder to take effect.");

	const advancedRow = body.createDiv({ cls: "amr-advanced" });
	advancedRow.hidden = true;
	advancedButton.addEventListener("click", () => {
		advancedRow.hidden = !advancedRow.hidden;
	});
	renderAdvancedRuleOptions(advancedRow, ctx.app, rule, onFieldChange, ctx.templatesFolder);

	const subSection = body.createDiv({ cls: "amr-subrules" });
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
		newSub.patternBuilder = defaultPatternBuilder();
		newSub.tagBuilders = [defaultTagBuilder()];
		newSub.folderBuilder = { base: "", subfolder: false };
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
