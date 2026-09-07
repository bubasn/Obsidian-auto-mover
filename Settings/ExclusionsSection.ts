import { ExclusionRule } from "Models/ExclusionRule";
import { isMatcherIncomplete } from "Models/Matcher";
import type AutoMoverPlugin from "main";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { Setting, setIcon, setTooltip, type App } from "obsidian";
import { renderMatchTypeSelect, renderMatcherValueFields } from "./MatcherFields";
import { renumberCardList } from "./RuleCard";

export interface ExclusionSectionContext {
	app: App;
	onChange: () => void;
	registerCard: (exclusion: ExclusionRule, el: HTMLElement) => void;
	unregisterCard: (exclusion: ExclusionRule) => void;
}

function renderExclusionCard(listEl: HTMLElement, exclusion: ExclusionRule, ctx: ExclusionSectionContext, plugin: AutoMoverPlugin): HTMLElement {
	const card = listEl.createDiv({ cls: "amr-card" });
	ctx.registerCard(exclusion, card);
	if (isMatcherIncomplete(exclusion)) card.classList.add("is-invalid");
	const onFieldChange = () => {
		card.classList.toggle("is-invalid", isMatcherIncomplete(exclusion));
		ctx.onChange();
	};

	const header = card.createDiv({ cls: "amr-card-header" });
	header.createSpan({ cls: "amr-card-index" });
	const actions = header.createDiv({ cls: "amr-card-actions" });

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
	setIcon(deleteButton, "trash-2");
	setTooltip(deleteButton, "Delete exclusion");
	deleteButton.addEventListener("click", () => {
		const idx = plugin.settings.exclusionRules.indexOf(exclusion);
		if (idx !== -1) plugin.settings.exclusionRules.splice(idx, 1);
		ctx.unregisterCard(exclusion);
		card.remove();
		renumberCardList(listEl);
		ctx.onChange();
	});

	const fields = card.createDiv({ cls: "amr-card-fields" });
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
		onChange: onFieldChange,
		attachFileNameSuggest: (input: HTMLInputElement) =>
			attachFolderSuggest(ctx.app, input, (path) => {
				exclusion.pattern = path;
				onFieldChange();
			}),
	};
	renderMatcherValueFields(valueFieldsContainer, exclusion, matcherFieldOptions);

	const invalidMsg = card.createDiv({ cls: "amr-invalid-msg" });
	invalidMsg.setText("Needs a complete match condition to take effect.");

	renumberCardList(listEl);
	return card;
}

export function renderExclusionsSection(containerEl: HTMLElement, plugin: AutoMoverPlugin, ctx: ExclusionSectionContext): void {
	const section = containerEl.createDiv({ cls: "amr-section" });
	new Setting(section).setName("Exclusions").setHeading();
	section.createEl("p", {
		cls: "amr-section-desc",
		text: "Notes matching any exclusion below are never moved, no matter what - checked before every rule. Kept deliberately simple: one condition, no folder, no sub-rules.",
	});

	const addButton = section.createEl("button", { cls: "amr-add-button" });
	setIcon(addButton.createSpan(), "plus");
	addButton.createSpan({ text: "Add exclusion" });

	const list = section.createDiv({ cls: "amr-rule-list" });

	let emptyState: HTMLElement | null = null;
	if (plugin.settings.exclusionRules.length === 0) {
		emptyState = list.createEl("p", { cls: "amr-empty-state", text: "No exclusions - every note is eligible to be moved." });
	}

	addButton.addEventListener("click", () => {
		emptyState?.remove();
		emptyState = null;
		const exclusion = new ExclusionRule();
		plugin.settings.exclusionRules.push(exclusion);
		renderExclusionCard(list, exclusion, ctx, plugin);
		renumberCardList(list);
		ctx.onChange();
	});

	for (const exclusion of plugin.settings.exclusionRules) {
		renderExclusionCard(list, exclusion, ctx, plugin);
	}
}
