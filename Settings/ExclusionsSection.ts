import { ExclusionRule } from "Models/ExclusionRule";
import { defaultPatternBuilder, defaultTagBuilder, isMatcherIncomplete } from "Models/Matcher";
import type AutoMoverPlugin from "main";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { describeExclusion } from "Utils/RuleSummaryUtil";
import { Setting, setIcon, setTooltip, type App } from "obsidian";
import { renderMatchTypeSelect, renderMatcherValueFields } from "./MatcherFields";
import { attachConfirmDelete, attachDragHandle, insertCardAt, renumberCardList, setAllCardsCollapsed, showUndoNotice } from "./RuleCard";

export interface ExclusionSectionContext {
	app: App;
	onChange: () => void;
	registerCard: (exclusion: ExclusionRule, el: HTMLElement) => void;
	unregisterCard: (exclusion: ExclusionRule) => void;
}

interface AmrCardEl extends HTMLElement {
	amrSetCollapsed?: (collapsed: boolean) => void;
	amrItem?: unknown;
}

export interface ExclusionsSectionHandle {
	updateCount: () => void;
}

function renderExclusionCard(listEl: HTMLElement, exclusion: ExclusionRule, ctx: ExclusionSectionContext, plugin: AutoMoverPlugin): HTMLElement {
	const card = listEl.createDiv({ cls: "amr-card" }) as AmrCardEl;
	ctx.registerCard(exclusion, card);
	if (isMatcherIncomplete(exclusion)) card.classList.add("is-invalid");
	const onFieldChange = () => {
		card.classList.toggle("is-invalid", isMatcherIncomplete(exclusion));
		ctx.onChange();
	};

	const header = card.createDiv({ cls: "amr-card-header" });

	const dragHandle = header.createSpan({ cls: "amr-drag-handle" });
	setIcon(dragHandle, "grip-vertical");
	setTooltip(dragHandle, "Drag to reorder");
	attachDragHandle(card, dragHandle, listEl, exclusion, plugin.settings.exclusionRules, ctx.onChange);

	const collapseToggle = header.createEl("button", { cls: "amr-icon-button amr-collapse-toggle" });
	setTooltip(collapseToggle, "Collapse/expand this exclusion");

	header.createSpan({ cls: "amr-card-index" });

	const nameInput = header.createEl("input", {
		cls: "amr-card-name-input",
		value: exclusion.name,
		attr: { placeholder: "Name this exclusion (optional)" },
	});
	nameInput.addEventListener("change", () => {
		exclusion.name = nameInput.value;
		ctx.onChange();
	});

	const actions = header.createDiv({ cls: "amr-card-actions" });

	const enabledToggle = actions.createEl("button", { cls: "amr-icon-button" });
	const refreshEnabledToggle = () => {
		const isEnabled = exclusion.enabled !== false;
		setIcon(enabledToggle, isEnabled ? "eye" : "eye-off");
		setTooltip(enabledToggle, isEnabled ? "Enabled - click to disable" : "Disabled - click to enable");
		enabledToggle.classList.toggle("amr-icon-button-off", !isEnabled);
		card.classList.toggle("is-disabled", !isEnabled);
	};
	refreshEnabledToggle();
	enabledToggle.addEventListener("click", () => {
		exclusion.enabled = exclusion.enabled === false;
		refreshEnabledToggle();
		ctx.onChange();
	});

	const duplicateButton = actions.createEl("button", { cls: "amr-icon-button" });
	setIcon(duplicateButton, "copy-plus");
	setTooltip(duplicateButton, "Duplicate exclusion");
	duplicateButton.addEventListener("click", () => {
		const clone = new ExclusionRule({ ...exclusion, tags: [...exclusion.tags] });
		plugin.settings.exclusionRules.push(clone);
		renderExclusionCard(listEl, clone, ctx, plugin);
		renumberCardList(listEl);
		ctx.onChange();
	});

	const deleteButton = actions.createEl("button", { cls: "amr-icon-button amr-icon-button-danger" });
	attachConfirmDelete(deleteButton, "Delete exclusion", () => {
		const idx = plugin.settings.exclusionRules.indexOf(exclusion);
		if (idx !== -1) plugin.settings.exclusionRules.splice(idx, 1);
		ctx.unregisterCard(exclusion);
		card.remove();
		renumberCardList(listEl);
		ctx.onChange();

		showUndoNotice("Exclusion deleted.", () => {
			if (idx === -1) return;
			plugin.settings.exclusionRules.splice(idx, 0, exclusion);
			const restored = renderExclusionCard(listEl, exclusion, ctx, plugin);
			insertCardAt(listEl, idx, restored);
			ctx.onChange();
		});
	});

	const body = card.createDiv({ cls: "amr-card-body" });
	const summary = card.createDiv({ cls: "amr-card-summary" });
	const renderSummary = () => {
		summary.empty();
		summary.createDiv({ cls: "amr-card-summary-line", text: describeExclusion(exclusion) });
	};

	const applyCollapsed = (collapsed: boolean) => {
		exclusion.collapsed = collapsed;
		body.hidden = collapsed;
		summary.hidden = !collapsed;
		setIcon(collapseToggle, collapsed ? "chevron-right" : "chevron-down");
		if (collapsed) renderSummary();
	};
	card.amrSetCollapsed = (collapsed: boolean) => {
		applyCollapsed(collapsed);
		ctx.onChange();
	};
	collapseToggle.addEventListener("click", () => card.amrSetCollapsed?.(!exclusion.collapsed));
	applyCollapsed(exclusion.collapsed);

	const fields = body.createDiv({ cls: "amr-card-fields" });
	renderMatchTypeSelect(
		fields,
		exclusion,
		() => renderMatcherValueFields(valueFieldsContainer, exclusion, matcherFieldOptions),
		onFieldChange,
	);

	const valueFieldsContainer = fields.createDiv({ cls: "amr-matcher-fields" });
	const matcherFieldOptions = {
		app: ctx.app,
		fileNameLabel: "File path",
		fileNamePlaceholder: "e.g. ^Templates/ or Archive/",
		fileNameSimplePlaceholder: "e.g. Archive",
		onChange: onFieldChange,
		fileNameTarget: "path" as const,
		attachFileNameSuggest: (input: HTMLInputElement, onChoose: (value: string) => void) => attachFolderSuggest(ctx.app, input, onChoose),
	};
	renderMatcherValueFields(valueFieldsContainer, exclusion, matcherFieldOptions);

	const invalidMsg = body.createDiv({ cls: "amr-invalid-msg" });
	invalidMsg.setText("Needs a complete match condition to take effect.");

	renumberCardList(listEl);
	return card;
}

export function renderExclusionsSection(containerEl: HTMLElement, plugin: AutoMoverPlugin, ctx: ExclusionSectionContext): ExclusionsSectionHandle {
	const section = containerEl.createDiv({ cls: "amr-section" });
	const sectionHeader = section.createDiv({ cls: "amr-section-header" });
	const heading = new Setting(sectionHeader).setName("Exclusions").setHeading();
	const updateCount = () => {
		const total = plugin.settings.exclusionRules.length;
		const disabled = plugin.settings.exclusionRules.filter((e) => e.enabled === false).length;
		heading.setName(`Exclusions (${total}${disabled > 0 ? `, ${disabled} disabled` : ""})`);
	};
	updateCount();
	const collapseAllButton = sectionHeader.createEl("button", { cls: "amr-collapse-all-button", text: "Collapse all" });
	const expandAllButton = sectionHeader.createEl("button", { cls: "amr-collapse-all-button", text: "Expand all" });
	collapseAllButton.addEventListener("click", () => setAllCardsCollapsed(list, true));
	expandAllButton.addEventListener("click", () => setAllCardsCollapsed(list, false));

	section.createEl("p", {
		cls: "amr-section-desc",
		text: "Notes matching any exclusion below are never moved, no matter what - checked before every rule. Kept deliberately simple: one condition, no folder, no sub-rules.",
	});

	function createAddButton(): HTMLButtonElement {
		const button = section.createEl("button", { cls: "amr-add-button" });
		setIcon(button.createSpan(), "plus");
		button.createSpan({ text: "Add exclusion" });
		return button;
	}

	// Top + bottom, same reasoning as RulesSection.ts's "Add rule" - avoids scrolling
	// back up to the top just to add another exclusion once the list is already long.
	const topAddButton = createAddButton();

	const list = section.createDiv({ cls: "amr-rule-list" });

	let emptyState: HTMLElement | null = null;
	if (plugin.settings.exclusionRules.length === 0) {
		emptyState = list.createEl("p", { cls: "amr-empty-state", text: "No exclusions - every note is eligible to be moved." });
	}

	const bottomAddButton = createAddButton();

	const addExclusion = () => {
		emptyState?.remove();
		emptyState = null;
		const exclusion = new ExclusionRule();
		exclusion.patternBuilder = defaultPatternBuilder();
		exclusion.tagBuilders = [defaultTagBuilder()];
		plugin.settings.exclusionRules.push(exclusion);
		renderExclusionCard(list, exclusion, ctx, plugin);
		renumberCardList(list);
		ctx.onChange();
	};
	topAddButton.addEventListener("click", addExclusion);
	bottomAddButton.addEventListener("click", addExclusion);

	for (const exclusion of plugin.settings.exclusionRules) {
		renderExclusionCard(list, exclusion, ctx, plugin);
	}

	return { updateCount };
}
