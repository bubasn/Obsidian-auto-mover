import { ExclusionRule } from "Models/ExclusionRule";
import { defaultPatternBuilder, defaultTagBuilder, isMatcherIncomplete } from "Models/Matcher";
import type AutoMoverPlugin from "main";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { describeExclusion } from "Utils/RuleSummaryUtil";
import { Setting, setIcon, setTooltip, type App } from "obsidian";
import { renderMatchTypeSelect, renderMatcherValueFields } from "./MatcherFields";
import {
	attachConfirmDelete,
	attachDragHandle,
	insertCardAt,
	refreshCollapseToggle,
	refreshEnabledToggle,
	renderCardHeader,
	renumberCardList,
	setAllCardsCollapsed,
	showUndoNotice,
} from "./RuleCard";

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

	const { dragHandle, collapseToggle, nameInput, actions } = renderCardHeader(card, "exclusion");
	attachDragHandle(card, dragHandle, listEl, exclusion, plugin.settings.exclusionRules, ctx.onChange);
	nameInput.value = exclusion.name;
	nameInput.addEventListener("change", () => {
		exclusion.name = nameInput.value;
		ctx.onChange();
	});

	const enabledToggle = actions.createEl("button", { cls: "amr-icon-button", attr: { type: "button" } });
	refreshEnabledToggle(enabledToggle, card, exclusion.enabled !== false, "exclusion");
	enabledToggle.addEventListener("click", () => {
		exclusion.enabled = exclusion.enabled === false;
		refreshEnabledToggle(enabledToggle, card, exclusion.enabled !== false, "exclusion");
		ctx.onChange();
	});

	const duplicateButton = actions.createEl("button", { cls: "amr-icon-button", attr: { type: "button" } });
	setIcon(duplicateButton, "copy-plus");
	setTooltip(duplicateButton, "Duplicate exclusion");
	duplicateButton.addEventListener("click", () => {
		// A deep copy: the old spread shared patternBuilder/tagBuilders with the original,
		// so editing the copy's builder changed what the original's card showed. It also
		// dropped the name and enabled state.
		const clone: ExclusionRule = Object.assign(new ExclusionRule(), JSON.parse(JSON.stringify(exclusion)));
		plugin.settings.exclusionRules.push(clone);
		renderExclusionCard(listEl, clone, ctx, plugin);
		renumberCardList(listEl);
		ctx.onChange();
	});

	const deleteButton = actions.createEl("button", { cls: "amr-icon-button amr-icon-button-danger", attr: { type: "button" } });
	attachConfirmDelete(deleteButton, "Delete exclusion (click twice)", () => {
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
		refreshCollapseToggle(collapseToggle, collapsed, "exclusion");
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
		fileNameLabel: "File or folder path",
		fileNamePlaceholder: "e.g. ^Templates/ or Archive/",
		fileNameSimplePlaceholder: "e.g. Archive (pick a folder)",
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
	const collapseAllButton = sectionHeader.createEl("button", { cls: "amr-collapse-all-button", text: "Collapse all", attr: { type: "button", "aria-label": "Collapse all exclusions" } });
	const expandAllButton = sectionHeader.createEl("button", { cls: "amr-collapse-all-button", text: "Expand all", attr: { type: "button", "aria-label": "Expand all exclusions" } });
	collapseAllButton.addEventListener("click", () => setAllCardsCollapsed(list, true));
	expandAllButton.addEventListener("click", () => setAllCardsCollapsed(list, false));

	section.createEl("p", {
		cls: "amr-section-desc",
		text: "A file that matches any exclusion is never moved. Exclusions are checked before every rule. A path exclusion is tested against the full path, so picking a folder with \"Exact match\" excludes everything inside it.",
	});

	function createAddButton(): HTMLButtonElement {
		const button = section.createEl("button", { cls: "amr-add-button", attr: { type: "button" } });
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
