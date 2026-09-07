import type { Matcher, TagMatchMode } from "Models/Matcher";
import { MATCH_TYPES, MATCH_TYPE_LABELS, type MatchType } from "Models/MatchType";
import { attachTagSuggest } from "Utils/TagSuggest";
import { setIcon, setTooltip, type App } from "obsidian";

export interface MatcherFieldsOptions {
	app: App;
	/** "File name" for a Rule (matched against the note's title) or "File path" for an Exclusion (matched against the full path, so a whole folder can be excluded). */
	fileNameLabel: string;
	fileNamePlaceholder: string;
	onChange: () => void;
	/** Optional autocomplete wired onto the fileName pattern input - e.g. exclusions suggest existing folders, since that field is matched against the full path. */
	attachFileNameSuggest?: (inputEl: HTMLInputElement) => void;
}

/** The "Match on" type dropdown, shared by rule cards and exclusion cards. `onTypeChange` re-renders just the value fields below it - the rest of the card is untouched. */
export function renderMatchTypeSelect(container: HTMLElement, matcher: Matcher, onTypeChange: () => void, onChange: () => void): void {
	const field = container.createDiv({ cls: "amr-field amr-field-narrow" });
	field.createEl("label", { text: "Match on", cls: "amr-field-label" });
	const select = field.createEl("select", { cls: "rule_input" });
	for (const type of MATCH_TYPES) select.createEl("option", { text: MATCH_TYPE_LABELS[type], value: type });
	select.value = matcher.matchType;
	select.onchange = (e) => {
		matcher.matchType = (e.target as HTMLSelectElement).value as MatchType;
		onChange();
		onTypeChange();
	};
}

/** Renders (replacing whatever was there) the fields specific to `matcher.matchType` into `container`. */
export function renderMatcherValueFields(container: HTMLElement, matcher: Matcher, options: MatcherFieldsOptions): void {
	container.empty();

	if (matcher.matchType === "fileName") {
		const field = container.createDiv({ cls: "amr-field" });
		field.createEl("label", { text: `${options.fileNameLabel} (string or regex)`, cls: "amr-field-label" });
		const input = field.createEl("input", {
			value: matcher.pattern,
			cls: "rule_input",
			attr: { placeholder: options.fileNamePlaceholder },
		});
		input.addEventListener("change", (e) => {
			matcher.pattern = (e.target as HTMLInputElement).value;
			options.onChange();
		});
		options.attachFileNameSuggest?.(input);
		return;
	}

	if (matcher.matchType === "tag") {
		const field = container.createDiv({ cls: "amr-field" });
		field.createEl("label", { text: "Tag(s) - string or regex", cls: "amr-field-label" });
		const renderTagList = () => {
			const existing = field.querySelector(".rule_tag_list");
			existing?.remove();
			const tagsColumn = field.createDiv({ cls: "rule_tag_list" });
			matcher.tags.forEach((tagPattern, idx) => {
				const tagRow = tagsColumn.createDiv({ cls: "rule_tag_row" });
				const tagInput = tagRow.createEl("input", {
					value: tagPattern,
					cls: "rule_input",
					attr: { placeholder: "e.g. #areas/uu/course/(.+)" },
				});
				tagInput.addEventListener("change", (e) => {
					matcher.tags[idx] = (e.target as HTMLInputElement).value;
					options.onChange();
				});
				attachTagSuggest(options.app, tagInput, (tag) => {
					matcher.tags[idx] = tag;
					options.onChange();
				});
				if (matcher.tags.length > 1) {
					const removeButton = tagRow.createEl("button", { cls: "amr-icon-button amr-icon-button-danger" });
					setIcon(removeButton, "x");
					setTooltip(removeButton, "Remove this tag pattern");
					removeButton.addEventListener("click", () => {
						matcher.tags.splice(idx, 1);
						options.onChange();
						renderTagList();
					});
				}
			});
			const addButton = tagsColumn.createEl("button", { cls: "amr-add-tag-button", text: "+ tag pattern" });
			addButton.addEventListener("click", () => {
				matcher.tags.push("");
				renderTagList();
			});
		};
		renderTagList();

		const matchModeField = container.createDiv({ cls: "amr-field amr-field-narrow" });
		matchModeField.createEl("label", { text: "Match mode", cls: "amr-field-label" });
		const matchModeSelect = matchModeField.createEl("select", { cls: "rule_input" });
		matchModeSelect.createEl("option", { text: "Any tag (OR)", value: "any" });
		matchModeSelect.createEl("option", { text: "All tags (AND)", value: "all" });
		matchModeSelect.value = matcher.matchMode;
		matchModeSelect.onchange = (e) => {
			matcher.matchMode = (e.target as HTMLSelectElement).value as TagMatchMode;
			options.onChange();
		};
		return;
	}

	// frontmatter
	const fieldNameField = container.createDiv({ cls: "amr-field amr-field-narrow" });
	fieldNameField.createEl("label", { text: "Frontmatter field", cls: "amr-field-label" });
	const fieldNameInput = fieldNameField.createEl("input", {
		value: matcher.frontmatterField,
		cls: "rule_input",
		attr: { placeholder: "e.g. Project, type, status" },
	});
	fieldNameInput.addEventListener("change", (e) => {
		matcher.frontmatterField = (e.target as HTMLInputElement).value;
		options.onChange();
	});

	const valueField = container.createDiv({ cls: "amr-field" });
	valueField.createEl("label", { text: "Field value (string or regex)", cls: "amr-field-label" });
	const valueInput = valueField.createEl("input", {
		value: matcher.pattern,
		cls: "rule_input",
		attr: { placeholder: "e.g. Website Redesign" },
	});
	valueInput.addEventListener("change", (e) => {
		matcher.pattern = (e.target as HTMLInputElement).value;
		options.onChange();
	});
}
