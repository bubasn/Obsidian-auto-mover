import { defaultTagBuilder, type Matcher, type TagMatchMode } from "Models/Matcher";
import { MATCH_TYPES, MATCH_TYPE_LABELS, type MatchType } from "Models/MatchType";
import {
	buildTagPattern,
	buildTextPattern,
	looksLikeRegex,
	TAG_PATTERN_MODES,
	TAG_PATTERN_MODE_LABELS,
	TEXT_PATTERN_MODES,
	TEXT_PATTERN_MODE_LABELS,
	type TagPatternMode,
	type TextPatternMode,
	type TextPatternTarget,
} from "Utils/PatternBuilderUtil";
import { attachTagSuggest } from "Utils/TagSuggest";
import { humanizePattern } from "Utils/RuleSummaryUtil";
import { setIcon, setTooltip, type App } from "obsidian";

/**
 * Attaches a live "Reads as: ..." caption under a raw-regex pattern input, translating
 * regex capture-group syntax (e.g. "(.+)") into a plain-language placeholder (e.g.
 * "‹anything›") - only shown when the pattern actually contains something worth
 * translating, so a plain literal pattern doesn't get a redundant caption.
 */
function attachPatternHint(field: HTMLElement, input: HTMLInputElement): void {
	const hint = field.createDiv({ cls: "amr-pattern-hint" });
	const update = () => {
		const humanized = humanizePattern(input.value);
		if (input.value !== "" && humanized !== input.value) {
			hint.setText(`Reads as: ${humanized}`);
			hint.hidden = false;
		} else {
			hint.hidden = true;
		}
	};
	update();
	input.addEventListener("input", update);
}

/** Plain `new RegExp` syntax check - deliberately not `MatcherUtil.isValidRegex`, which also logs to the console on every failure; that's fine for an actual match attempt but would spam the console on every keystroke of a raw pattern field. */
function isValidRegexSyntax(pattern: string): boolean {
	try {
		new RegExp(pattern);
		return true;
	} catch {
		return false;
	}
}

/** Attaches a live "Invalid regex pattern" error under a raw-regex input - shown only once the field has actual (broken) regex syntax in it, since an invalid pattern otherwise just silently never matches. */
function attachRegexError(field: HTMLElement, input: HTMLInputElement): void {
	const error = field.createDiv({ cls: "amr-field-error" });
	const update = () => {
		const valid = input.value === "" || isValidRegexSyntax(input.value);
		error.setText(valid ? "" : "Invalid regex pattern - this condition will never match.");
		error.hidden = valid;
	};
	update();
	input.addEventListener("input", update);
}

export interface MatcherFieldsOptions {
	app: App;
	/** "File name" for a Rule (matched against the note's title) or "File path" for an Exclusion (matched against the full path, so a whole folder can be excluded). */
	fileNameLabel: string;
	/** Placeholder for the raw-regex field - can (and should) show regex syntax, e.g. "Scroll (\\d+)". */
	fileNamePlaceholder: string;
	/** Placeholder for the simple builder's plain base-value field - a literal example, no regex syntax, so it doesn't contradict the whole point of the simple builder. */
	fileNameSimplePlaceholder: string;
	onChange: () => void;
	/** What the simple builder's file-name pattern is tested against - "name" for a rule, "path" for an exclusion (so "Exact match" on a folder covers its contents). */
	fileNameTarget: TextPatternTarget;
	/**
	 * Optional autocomplete for the fileName pattern's *currently shown* input - e.g.
	 * exclusions suggest existing folders, since that field is matched against the full
	 * path. Takes `onChoose` rather than reaching into the matcher itself, since which
	 * field is showing (simple base value vs. raw pattern) - and therefore what a
	 * selection should actually update - depends on the field's current mode.
	 */
	attachFileNameSuggest?: (inputEl: HTMLInputElement, onChoose: (value: string) => void) => void;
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

/**
 * Renders a "use the simple builder instead" / "type it as regex instead" link below a
 * field, letting the user manually cross between the two modes rather than only ever
 * being switched into regex mode automatically. Switching to regex keeps whatever
 * regex is already in effect; switching to simple always starts from a blank base,
 * since an arbitrary regex can't reliably be turned back into a base value + strategy.
 */
function renderModeSwitchLink(container: HTMLElement, isRaw: boolean, onSwitch: () => void): void {
	const link = container.createEl("span", { cls: "amr-mode-link", text: isRaw ? "Use simple builder instead" : "Type regex instead" });
	link.addEventListener("click", onSwitch);
}

/** Renders the base-value input + strategy dropdown for a "fileName"-style simple builder, or a plain regex field once raw mode is active (by explicit switch or auto-detected regex syntax). */
function renderTextPatternField(
	field: HTMLElement,
	label: string,
	placeholder: string,
	simplePlaceholder: string,
	matcher: Matcher,
	getPattern: () => string,
	setPattern: (value: string) => void,
	onChange: () => void,
	rerender: () => void,
	attachSuggest: ((inputEl: HTMLInputElement, onChoose: (value: string) => void) => void) | undefined,
	target: TextPatternTarget,
): void {
	field.empty();
	field.createEl("label", { text: `${label}${matcher.patternBuilder ? "" : " (string or regex)"}`, cls: "amr-field-label" });

	if (matcher.patternBuilder) {
		const builder = matcher.patternBuilder;
		const row = field.createDiv({ cls: "amr-simple-builder-row" });
		const baseInput = row.createEl("input", { value: builder.base, cls: "rule_input", attr: { placeholder: simplePlaceholder } });
		const modeSelect = row.createEl("select", { cls: "rule_input amr-mode-select" });
		for (const mode of TEXT_PATTERN_MODES) modeSelect.createEl("option", { text: TEXT_PATTERN_MODE_LABELS[mode], value: mode });
		modeSelect.value = builder.mode;

		const commit = () => {
			builder.base = baseInput.value;
			setPattern(buildTextPattern(builder.base, modeSelect.value as TextPatternMode, target));
			onChange();
		};
		baseInput.addEventListener("change", () => {
			if (looksLikeRegex(baseInput.value)) {
				matcher.patternBuilder = undefined;
				setPattern(baseInput.value);
				onChange();
				rerender();
				return;
			}
			commit();
		});
		modeSelect.addEventListener("change", () => {
			builder.mode = modeSelect.value as TextPatternMode;
			commit();
		});
		attachSuggest?.(baseInput, (value) => {
			baseInput.value = value;
			commit();
		});
		renderModeSwitchLink(field, false, () => {
			matcher.patternBuilder = undefined;
			rerender();
		});
	} else {
		const input = field.createEl("input", { value: getPattern(), cls: "rule_input", attr: { placeholder } });
		input.addEventListener("change", (e) => {
			setPattern((e.target as HTMLInputElement).value);
			onChange();
		});
		attachSuggest?.(input, (value) => {
			setPattern(value);
			onChange();
		});
		attachPatternHint(field, input);
		attachRegexError(field, input);
		renderModeSwitchLink(field, true, () => {
			matcher.patternBuilder = { mode: "exact", base: "" };
			setPattern("");
			onChange();
			rerender();
		});
	}
}

/** Renders one tag pattern row's value input - the simple builder (base + exact/subtags) or, once raw, a plain regex field. */
function renderTagPatternRow(row: HTMLElement, matcher: Matcher, idx: number, app: App, onChange: () => void, rerender: () => void): void {
	const builder = matcher.tagBuilders?.[idx];
	const wrap = row.createDiv({ cls: "amr-pattern-field" });

	if (builder) {
		const inputRow = wrap.createDiv({ cls: "amr-simple-builder-row" });
		const baseInput = inputRow.createEl("input", {
			value: builder.base,
			cls: "rule_input",
			attr: { placeholder: "e.g. #resources/uu/course" },
		});
		const modeSelect = inputRow.createEl("select", { cls: "rule_input amr-mode-select" });
		for (const mode of TAG_PATTERN_MODES) modeSelect.createEl("option", { text: TAG_PATTERN_MODE_LABELS[mode], value: mode });
		modeSelect.value = builder.mode;

		const commit = () => {
			builder.base = baseInput.value;
			matcher.tags[idx] = buildTagPattern(builder.base, modeSelect.value as TagPatternMode);
			onChange();
		};
		baseInput.addEventListener("change", () => {
			if (looksLikeRegex(baseInput.value)) {
				if (matcher.tagBuilders) matcher.tagBuilders[idx] = undefined;
				matcher.tags[idx] = baseInput.value;
				onChange();
				rerender();
				return;
			}
			commit();
		});
		modeSelect.addEventListener("change", () => {
			builder.mode = modeSelect.value as TagPatternMode;
			commit();
		});
		attachTagSuggest(app, baseInput, () => commit());
		if (modeSelect.value === "subtags") {
			wrap.createDiv({ cls: "amr-field-hint", text: "Matches subtags at any depth (e.g. .../ds/week1) - not the tag itself." });
		}
		renderModeSwitchLink(wrap, false, () => {
			if (matcher.tagBuilders) matcher.tagBuilders[idx] = undefined;
			rerender();
		});
	} else {
		const tagInput = wrap.createEl("input", {
			value: matcher.tags[idx],
			cls: "rule_input",
			attr: { placeholder: "e.g. #meeting or #areas/uu/course/(.+)" },
		});
		tagInput.addEventListener("change", (e) => {
			matcher.tags[idx] = (e.target as HTMLInputElement).value;
			onChange();
		});
		attachTagSuggest(app, tagInput, (tag) => {
			matcher.tags[idx] = tag;
			onChange();
		});
		attachPatternHint(wrap, tagInput);
		attachRegexError(wrap, tagInput);
		renderModeSwitchLink(wrap, true, () => {
			matcher.tagBuilders = matcher.tagBuilders ?? [];
			matcher.tagBuilders[idx] = defaultTagBuilder();
			matcher.tags[idx] = "";
			onChange();
			rerender();
		});
	}
}

/** Renders (replacing whatever was there) the fields specific to `matcher.matchType` into `container`. */
export function renderMatcherValueFields(container: HTMLElement, matcher: Matcher, options: MatcherFieldsOptions): void {
	container.empty();

	if (matcher.matchType === "fileName") {
		const field = container.createDiv({ cls: "amr-field" });
		const rerender = () => renderMatcherValueFields(container, matcher, options);
		renderTextPatternField(
			field,
			options.fileNameLabel,
			options.fileNamePlaceholder,
			options.fileNameSimplePlaceholder,
			matcher,
			() => matcher.pattern,
			(value) => (matcher.pattern = value),
			options.onChange,
			rerender,
			options.attachFileNameSuggest,
			options.fileNameTarget,
		);
		return;
	}

	if (matcher.matchType === "tag") {
		const field = container.createDiv({ cls: "amr-field" });
		field.createEl("label", { text: "Tag(s)", cls: "amr-field-label" });
		const rerenderAll = () => renderMatcherValueFields(container, matcher, options);
		const renderTagList = () => {
			const existing = field.querySelector(".rule_tag_list");
			existing?.remove();
			const tagsColumn = field.createDiv({ cls: "rule_tag_list" });
			matcher.tags.forEach((_tagPattern, idx) => {
				const tagRow = tagsColumn.createDiv({ cls: "rule_tag_row" });
				renderTagPatternRow(tagRow, matcher, idx, options.app, options.onChange, rerenderAll);
				if (matcher.tags.length > 1) {
					const removeButton = tagRow.createEl("button", { cls: "amr-icon-button amr-icon-button-danger" });
					setIcon(removeButton, "x");
					setTooltip(removeButton, "Remove this tag pattern");
					removeButton.addEventListener("click", () => {
						matcher.tags.splice(idx, 1);
						matcher.tagBuilders?.splice(idx, 1);
						options.onChange();
						renderTagList();
					});
				}
			});
			const addButton = tagsColumn.createEl("button", { cls: "amr-add-tag-button", text: "+ tag pattern" });
			addButton.addEventListener("click", () => {
				matcher.tags.push("");
				if (matcher.tagBuilders) matcher.tagBuilders[matcher.tags.length - 1] = defaultTagBuilder();
				options.onChange();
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
	attachPatternHint(valueField, valueInput);
	attachRegexError(valueField, valueInput);
}
