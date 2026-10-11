import type { ExclusionRule } from "Models/ExclusionRule";
import type { Rule } from "Models/Rule";
import type AutoMoverPlugin from "main";
import { setIcon, setTooltip } from "obsidian";
import { attachTagSuggest } from "Utils/TagSuggest";
import { createFieldLabel, linkLabel } from "./a11y";
import {
	buildPreviewContext,
	describeResolution,
	isPreviewInputEmpty,
	previewMatch,
	type PreviewFrontmatterField,
} from "Utils/PreviewUtil";

export interface GlobalPreviewHandle {
	update: () => void;
}

/**
 * The one "Try it" box for the whole settings tab: fill in a sample file name/path,
 * tags, and/or frontmatter fields, and it highlights exactly which exclusion or rule
 * (and, for a rule, which sub-rule chain) would apply, live as you type. `cardRegistry`
 * is shared with RulesSection/ExclusionsSection so this can find and highlight the
 * actual rendered card for whatever matched.
 */
export function renderGlobalPreview(
	containerEl: HTMLElement,
	plugin: AutoMoverPlugin,
	cardRegistry: Map<Rule | ExclusionRule, HTMLElement>,
): GlobalPreviewHandle {
	const box = containerEl.createDiv({ cls: "amr-preview amr-preview-global", attr: { role: "group", "aria-label": "Test a note" } });
	box.createEl("p", {
		cls: "amr-section-desc",
		text: "Enter a sample file name, tags or frontmatter. The matching exclusion or rule is marked above, in the same order real moves use. Nothing is moved.",
	});

	const row = box.createDiv({ cls: "amr-preview-row" });

	const fileNameField = row.createDiv({ cls: "amr-field" });
	const fileNameLabel = createFieldLabel(fileNameField, "File name or path");
	const fileNameInput = fileNameField.createEl("input", {
		cls: "rule_input",
		attr: { placeholder: "e.g. Meeting notes.md or Archive/Old.md" },
	});
	linkLabel(fileNameLabel, fileNameInput);

	// A row per tag, same shape as the frontmatter fields below - lets a note's tags be
	// entered (and autocompleted) one at a time instead of packed into one comma/space
	// separated string, matching how a rule's own tag conditions can list several.
	const tagsField = row.createDiv({ cls: "amr-field" });
	tagsField.setAttribute("role", "group");
	tagsField.setAttribute("aria-label", "Tags");
	tagsField.createEl("span", { text: "Tags", cls: "amr-field-label" });
	const tagsList = tagsField.createDiv({ cls: "rule_tag_list" });
	const previewTags: string[] = [""];

	// Deliberately not ".amr-field" - that class's row-oriented "flex: 1 1 16em" (meant
	// for a row-direction container) reserves ~16em of *height* here, since `box` is a
	// column flex container - that's what was causing the large dead space at the
	// bottom of this preview box.
	const frontmatterField = box.createDiv({ cls: "amr-preview-frontmatter" });
	frontmatterField.setAttribute("role", "group");
	frontmatterField.setAttribute("aria-label", "Frontmatter fields");
	frontmatterField.createEl("span", { text: "Frontmatter fields", cls: "amr-field-label" });
	const frontmatterList = frontmatterField.createDiv({ cls: "rule_tag_list" });
	const frontmatterFields: PreviewFrontmatterField[] = [{ field: "", value: "" }];

	const resultEl = box.createDiv({ cls: "amr-preview-result", attr: { role: "status", "aria-live": "polite" } });
	const idleText = "Fill in a file name, tags, or a frontmatter field above to see which rule would match.";
	resultEl.setText(idleText);

	// Each card also gets a text badge, so a match isn't shown by border colour alone.
	const setBadge = (card: HTMLElement | undefined, cls: "is-preview-match" | "is-preview-shadowed", text: string) => {
		if (!card) return;
		card.classList.add(cls);
		const badge = card.querySelector(".amr-card-header > .amr-card-badge");
		if (badge) badge.textContent = text;
	};
	const clearHighlights = () => {
		for (const el of cardRegistry.values()) {
			el.classList.remove("is-preview-match", "is-preview-shadowed");
			const badge = el.querySelector(".amr-card-header > .amr-card-badge");
			if (badge) badge.textContent = "";
		}
	};

	const update = () => {
		clearHighlights();
		const input = { fileNameOrPath: fileNameInput.value, tags: previewTags, frontmatterFields };
		if (isPreviewInputEmpty(input)) {
			resultEl.className = "amr-preview-result";
			resultEl.setText(idleText);
			return;
		}

		const ctx = buildPreviewContext(input);
		const result = previewMatch(
			ctx,
			plugin.settings.rules,
			plugin.settings.exclusionRules,
			plugin.settings.fuzzyFolderMatching,
			plugin.settings.defaultMatchStrategy,
			plugin.settings.autoCreateFolders,
		);

		if (result == null) {
			resultEl.className = "amr-preview-result is-nomatch";
			resultEl.setText("No rule matches - this note would stay in place.");
			return;
		}

		if ("excluded" in result) {
			setBadge(cardRegistry.get(result.excluded.exclusion), "is-preview-match", "✓ Excludes the test note");
			resultEl.className = "amr-preview-result is-nomatch";
			resultEl.setText(`Excluded by exclusion #${result.excluded.index + 1} - this note would never be moved.`);
			return;
		}

		for (const rule of result.rule.chain) {
			setBadge(cardRegistry.get(rule), "is-preview-match", "✓ Matches the test note");
		}
		resultEl.className = "amr-preview-result is-match";
		resultEl.empty();
		const chainNote = result.rule.chain.length > 1 ? ` via ${result.rule.chain.length} nested rules` : "";
		resultEl.createDiv({
			text: `Rule #${result.rule.index + 1} matches${chainNote} → ${describeResolution(result.rule.resolution, result.rule.autoCreateFolders)}`,
		});

		if (result.rule.shadowed.length > 0) {
			for (const shadow of result.rule.shadowed) {
				setBadge(cardRegistry.get(shadow.rule), "is-preview-shadowed", "! Also matches, but never runs");
			}
			const shadowedLabels = result.rule.shadowed.map((s) => `#${s.index + 1}`).join(", ");
			resultEl.createDiv({
				cls: "amr-preview-shadow-note",
				text: `Also matches rule ${shadowedLabels} further down, but ${
					result.rule.shadowed.length > 1 ? "they" : "it"
				} won't run - rule #${result.rule.index + 1} already claimed this note.`,
			});
		}
	};

	const renderTagsRows = () => {
		tagsList.empty();
		previewTags.forEach((tag, idx) => {
			const rowEl = tagsList.createDiv({ cls: "rule_tag_row" });
			const tagInput = rowEl.createEl("input", { cls: "rule_input", value: tag, attr: { placeholder: "e.g. #meeting", "aria-label": `Test tag ${idx + 1}` } });
			tagInput.addEventListener("input", () => {
				previewTags[idx] = tagInput.value;
				update();
			});
			attachTagSuggest(plugin.app, tagInput, (chosen) => {
				previewTags[idx] = chosen;
				tagInput.value = chosen;
				update();
			});
			if (previewTags.length > 1) {
				const removeButton = rowEl.createEl("button", { cls: "amr-icon-button amr-icon-button-danger", attr: { type: "button" } });
				setIcon(removeButton, "x");
				setTooltip(removeButton, "Remove this tag");
				removeButton.addEventListener("click", () => {
					previewTags.splice(idx, 1);
					renderTagsRows();
					update();
				});
			}
		});
		const addButton = tagsList.createEl("button", { cls: "amr-add-tag-button", text: "+ Add tag", attr: { type: "button" } });
		addButton.addEventListener("click", () => {
			previewTags.push("");
			renderTagsRows();
		});
	};
	renderTagsRows();

	const renderFrontmatterRows = () => {
		frontmatterList.empty();
		frontmatterFields.forEach((pair, idx) => {
			const rowEl = frontmatterList.createDiv({ cls: "rule_tag_row" });
			const fieldInput = rowEl.createEl("input", {
				cls: "rule_input",
				value: pair.field,
				attr: { placeholder: "Field (e.g. Project)", "aria-label": `Test frontmatter field ${idx + 1} name` },
			});
			const valueInput = rowEl.createEl("input", {
				cls: "rule_input",
				value: pair.value,
				attr: { placeholder: "Value (e.g. Website Redesign)", "aria-label": `Test frontmatter field ${idx + 1} value` },
			});
			fieldInput.addEventListener("input", () => {
				pair.field = fieldInput.value;
				update();
			});
			valueInput.addEventListener("input", () => {
				pair.value = valueInput.value;
				update();
			});
			if (frontmatterFields.length > 1) {
				const removeButton = rowEl.createEl("button", { cls: "amr-icon-button amr-icon-button-danger", attr: { type: "button" } });
				setIcon(removeButton, "x");
				setTooltip(removeButton, "Remove this frontmatter field");
				removeButton.addEventListener("click", () => {
					frontmatterFields.splice(idx, 1);
					renderFrontmatterRows();
					update();
				});
			}
		});
		const addButton = frontmatterList.createEl("button", { cls: "amr-add-tag-button", text: "+ Add field", attr: { type: "button" } });
		addButton.addEventListener("click", () => {
			frontmatterFields.push({ field: "", value: "" });
			renderFrontmatterRows();
		});
	};
	renderFrontmatterRows();

	fileNameInput.addEventListener("input", update);

	return { update };
}
