import { defaultPatternBuilder, defaultTagBuilder, isMatcherIncomplete } from "Models/Matcher";
import { Rule } from "Models/Rule";
import { attachFolderSuggest } from "Utils/FolderSuggest";
import { describeRuleTree } from "Utils/RuleSummaryUtil";
import { Notice, setIcon, setTooltip, type App, TFolder } from "obsidian";
import { renderAdvancedRuleOptions } from "./AdvancedRuleOptions";
import { createFieldLabel, createLinkButton, linkLabel } from "./a11y";
import { renderMatchTypeSelect, renderMatcherValueFields } from "./MatcherFields";

/** How long a delete button stays in its "click again to confirm" state before reverting on its own. */
const CONFIRM_DELETE_WINDOW_MS = 4000;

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

/** The direct-child cards of a list (not the cards of sub-rules nested inside them). */
function childCards(listEl: HTMLElement): AmrCardEl[] {
	return Array.from(listEl.children).filter((el): el is AmrCardEl => el.classList.contains("amr-card")) as AmrCardEl[];
}

/** Re-labels "#1", "#2", ... on the direct-child rule cards of `listEl` - called after any add/duplicate/delete so order still reads correctly without rebuilding any card. */
export function renumberCardList(listEl: HTMLElement): void {
	childCards(listEl).forEach((card, i) => {
		const indexEl = card.querySelector(".amr-card-header > .amr-card-index");
		if (indexEl) indexEl.textContent = `#${i + 1}`;
	});
}

/**
 * Sets the collapsed state of every direct-child rule card of `listEl` (top level
 * only - a sub-rule card several levels down is reached by first expanding its own
 * ancestors, same as it always was). Used by the section-level "Collapse all"/"Expand
 * all" buttons.
 */
export function setAllCardsCollapsed(listEl: HTMLElement, collapsed: boolean): void {
	childCards(listEl).forEach((card) => card.amrSetCollapsed?.(collapsed));
}

/** A rule/exclusion card element also carries a direct hook to change its own collapsed state - used by "Collapse all"/"Expand all" without needing a separate registry - and, once draggable, the item it represents, so a drop handler can read the new order straight back off the DOM. */
interface AmrCardEl extends HTMLElement {
	amrSetCollapsed?: (collapsed: boolean) => void;
	amrItem?: unknown;
}

/**
 * Wires up drag-to-reorder for the direct children of `listEl` the first time any card
 * in it asks for it - registered once per list (top-level rules, exclusions, or one
 * rule's sub-rules), not once per card, since the actual drag/drop listeners belong on
 * the shared container rather than on any one card.
 */
function enableListReordering(listEl: HTMLElement): void {
	const el = listEl as HTMLElement & { amrReorderEnabled?: boolean };
	if (el.amrReorderEnabled) return;
	el.amrReorderEnabled = true;

	const closestCardAfter = (y: number): AmrCardEl | null => {
		const cards = childCards(listEl).filter((card) => !card.classList.contains("amr-dragging"));
		let best: { offset: number; card: AmrCardEl | null } = { offset: Number.NEGATIVE_INFINITY, card: null };
		for (const card of cards) {
			const box = card.getBoundingClientRect();
			const offset = y - box.top - box.height / 2;
			if (offset < 0 && offset > best.offset) best = { offset, card };
		}
		return best.card;
	};

	listEl.addEventListener("dragover", (e) => {
		const dragging = childCards(listEl).find((card) => card.classList.contains("amr-dragging"));
		if (!dragging) return;
		e.preventDefault();
		const after = closestCardAfter(e.clientY);
		if (after == null) listEl.appendChild(dragging);
		else listEl.insertBefore(dragging, after);
	});
}

/**
 * Makes `card` reorderable within `listEl` by dragging `handle` - only the handle
 * initiates the native HTML5 drag (via `draggable` toggled on mousedown/mouseup), so
 * clicking or selecting text anywhere else in the card behaves normally. The handle is
 * also a button: with it focused, the Up/Down arrow keys move the card one place. After
 * either, the new DOM order is read back into `siblings` (the same array the card was
 * rendered from - `settings.rules`, `settings.exclusionRules`, or some ancestor's
 * `subRules`), and `onReorder` persists it.
 */
export function attachDragHandle<T>(card: AmrCardEl, handle: HTMLElement, listEl: HTMLElement, item: T, siblings: T[], onReorder: () => void): void {
	enableListReordering(listEl);
	card.amrItem = item;

	const commitOrder = () => {
		const newOrder: T[] = [];
		for (const el of childCards(listEl)) {
			const it = el.amrItem as T | undefined;
			if (it !== undefined) newOrder.push(it);
		}
		siblings.splice(0, siblings.length, ...newOrder);
		renumberCardList(listEl);
		onReorder();
	};

	handle.addEventListener("keydown", (e) => {
		if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
		e.preventDefault();
		const neighbour = e.key === "ArrowUp" ? card.previousElementSibling : card.nextElementSibling;
		if (!neighbour?.classList.contains("amr-card")) return;
		if (e.key === "ArrowUp") listEl.insertBefore(card, neighbour);
		else listEl.insertBefore(neighbour, card);
		commitOrder();
		handle.focus();
	});

	const startDrag = () => card.setAttribute("draggable", "true");
	const stopDrag = () => card.removeAttribute("draggable");
	handle.addEventListener("mousedown", startDrag);
	handle.addEventListener("mouseup", stopDrag);

	card.addEventListener("dragstart", (e) => {
		card.classList.add("amr-dragging");
		e.dataTransfer?.setData("text/plain", "");
		if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
	});
	card.addEventListener("dragend", () => {
		card.classList.remove("amr-dragging");
		stopDrag();
		commitOrder();
	});
}

/**
 * Wires a delete button to require a second click (within `CONFIRM_DELETE_WINDOW_MS`)
 * before actually deleting - since a rule can carry a whole tree of sub-rules, one
 * stray click on the wrong card would otherwise discard all of it with no warning.
 * Reverts back to a plain delete icon on its own if the second click doesn't come.
 */
/**
 * The shared card header: drag handle (also arrow-key reorder), collapse toggle, "#n"
 * index, optional name, and a badge the "Try it" box fills with text, so a match isn't
 * shown by border colour alone. Returns the elements the caller wires up.
 */
export function renderCardHeader(card: HTMLElement, kind: "rule" | "exclusion"): {
	header: HTMLElement;
	dragHandle: HTMLButtonElement;
	collapseToggle: HTMLButtonElement;
	nameInput: HTMLInputElement;
	actions: HTMLElement;
} {
	const header = card.createDiv({ cls: "amr-card-header" });
	const dragHandle = header.createEl("button", { cls: "amr-icon-button amr-drag-handle", attr: { type: "button" } });
	setIcon(dragHandle, "grip-vertical");
	setTooltip(dragHandle, `Drag, or press Up/Down, to reorder this ${kind}`);
	const collapseToggle = header.createEl("button", { cls: "amr-icon-button amr-collapse-toggle", attr: { type: "button" } });
	header.createSpan({ cls: "amr-card-index" });
	const nameInput = header.createEl("input", {
		cls: "amr-card-name-input",
		attr: { placeholder: `Name this ${kind} (optional)`, "aria-label": `${kind === "rule" ? "Rule" : "Exclusion"} name` },
	});
	header.createSpan({ cls: "amr-card-badge", attr: { "aria-live": "polite" } });
	const actions = header.createDiv({ cls: "amr-card-actions" });
	return { header, dragHandle, collapseToggle, nameInput, actions };
}

/** Collapse toggle icon, tooltip and aria-expanded for the current state. */
export function refreshCollapseToggle(button: HTMLButtonElement, collapsed: boolean, kind: "rule" | "exclusion"): void {
	setIcon(button, collapsed ? "chevron-right" : "chevron-down");
	setTooltip(button, `${collapsed ? "Expand" : "Collapse"} this ${kind}`);
	button.setAttribute("aria-expanded", String(!collapsed));
}

/** Enable/disable toggle: icon, tooltip, aria-pressed and the card's "is-disabled" state (which also shows an "off" label, not only the dimming). */
export function refreshEnabledToggle(button: HTMLButtonElement, card: HTMLElement, isEnabled: boolean, kind: "rule" | "exclusion"): void {
	setIcon(button, isEnabled ? "eye" : "eye-off");
	setTooltip(button, isEnabled ? `Enabled - click to turn this ${kind} off` : `Off - click to turn this ${kind} on`);
	button.setAttribute("aria-pressed", String(isEnabled));
	button.classList.toggle("amr-icon-button-off", !isEnabled);
	card.classList.toggle("is-disabled", !isEnabled);
}

export function attachConfirmDelete(button: HTMLButtonElement, defaultTooltip: string, onConfirmed: () => void): void {
	let timeoutId: ReturnType<typeof setTimeout> | null = null;
	const reset = () => {
		if (timeoutId) clearTimeout(timeoutId);
		timeoutId = null;
		button.classList.remove("amr-icon-button-confirming");
		setIcon(button, "trash-2");
		setTooltip(button, defaultTooltip);
	};
	reset();
	button.addEventListener("click", () => {
		if (timeoutId == null) {
			button.classList.add("amr-icon-button-confirming");
			setIcon(button, "check");
			setTooltip(button, "Click again to confirm delete");
			timeoutId = setTimeout(reset, CONFIRM_DELETE_WINDOW_MS);
			return;
		}
		reset();
		onConfirmed();
	});
}

/** Shows a dismissible "X deleted - Undo" toast. `onUndo` is only ever invoked once (clicking Undo immediately hides the notice). */
export function showUndoNotice(message: string, onUndo: () => void): void {
	let notice: Notice;
	const fragment = createFragment((el) => {
		el.createSpan({ text: `${message} ` });
		const undoLink = el.createEl("a", { text: "Undo", cls: "amr-undo-link" });
		undoLink.addEventListener("click", (e) => {
			e.preventDefault();
			onUndo();
			notice.hide();
		});
	});
	notice = new Notice(fragment, 8000);
}

/** Re-inserts a just-restored card at its original index within `listEl` - a card is otherwise always appended at the end when (re)rendered. */
export function insertCardAt(listEl: HTMLElement, index: number, card: HTMLElement): void {
	const referenceNode = listEl.children[index];
	if (referenceNode && referenceNode !== card) listEl.insertBefore(card, referenceNode);
	renumberCardList(listEl);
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
	const label = createFieldLabel(container, rule.folderBuilder ? "Move to folder" : "Move to folder (can contain $1, $2, ...)");

	const statusEl = container.createDiv({ cls: "amr-field-hint", attr: { "aria-live": "polite" } });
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
			attr: { placeholder: "e.g. Projects/Courses" },
		});
		linkLabel(label, baseInput);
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
		createLinkButton(container, "Type the folder (and $1/$2) directly instead", () => {
			rule.folderBuilder = undefined;
			rerender();
		});
	} else {
		const folderInput = container.createEl("input", {
			value: rule.folder,
			cls: "rule_input",
			attr: { placeholder: "e.g. Scrolls/$1" },
		});
		linkLabel(label, folderInput);
		folderInput.addEventListener("change", (e) => {
			rule.folder = (e.target as HTMLInputElement).value;
			onFieldChange();
		});
		attachFolderSuggest(ctx.app, folderInput, (path) => {
			rule.folder = path;
			onFieldChange();
		});
		createLinkButton(container, "Use simple builder instead", () => {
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

	const { dragHandle, collapseToggle, nameInput, actions } = renderCardHeader(card, "rule");
	attachDragHandle(card, dragHandle, listEl, rule, siblings, ctx.onChange);
	nameInput.value = rule.name;
	nameInput.addEventListener("change", () => {
		rule.name = nameInput.value;
		ctx.onChange();
	});

	const enabledToggle = actions.createEl("button", { cls: "amr-icon-button", attr: { type: "button" } });
	refreshEnabledToggle(enabledToggle, card, rule.enabled !== false, "rule");
	enabledToggle.addEventListener("click", () => {
		rule.enabled = rule.enabled === false;
		refreshEnabledToggle(enabledToggle, card, rule.enabled !== false, "rule");
		ctx.onChange();
	});

	const advancedButton = actions.createEl("button", { cls: "amr-icon-button", attr: { type: "button", "aria-expanded": "false" } });
	setIcon(advancedButton, "settings-2");
	setTooltip(advancedButton, "More options: folder matching, folder creation, folder-note template");

	const duplicateButton = actions.createEl("button", { cls: "amr-icon-button", attr: { type: "button" } });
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

	const deleteButton = actions.createEl("button", { cls: "amr-icon-button amr-icon-button-danger", attr: { type: "button" } });
	attachConfirmDelete(deleteButton, "Delete rule (click twice)", () => {
		const idx = siblings.indexOf(rule);
		if (idx !== -1) siblings.splice(idx, 1);
		ctx.unregisterCard(rule);
		card.remove();
		renumberCardList(listEl);
		ctx.onChange();

		showUndoNotice("Rule deleted.", () => {
			if (idx === -1) return;
			siblings.splice(idx, 0, rule);
			const restored = renderRuleCard(listEl, rule, siblings, ctx);
			insertCardAt(listEl, idx, restored);
			ctx.onChange();
		});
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
		refreshCollapseToggle(collapseToggle, collapsed, "rule");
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
		fileNameTarget: "name" as const,
	};
	renderMatcherValueFields(valueFieldsContainer, rule, matcherFieldOptions);

	const folderField = fields.createDiv({ cls: "amr-field" });
	const rerenderFolderField = () => {
		updateFolderStatus = renderFolderField(folderField, rule, ctx, onFieldChange, rerenderFolderField);
	};
	rerenderFolderField();

	const invalidMsg = body.createDiv({ cls: "amr-invalid-msg" });
	invalidMsg.setText("Needs a complete match condition and a destination folder to take effect.");

	const advancedRow = body.createDiv({ cls: "amr-advanced", attr: { role: "group", "aria-label": "More options" } });
	advancedRow.hidden = true;
	advancedButton.addEventListener("click", () => {
		advancedRow.hidden = !advancedRow.hidden;
		advancedButton.setAttribute("aria-expanded", String(!advancedRow.hidden));
		// A collapsed card hides its body, options included - opening the options opens the card.
		if (!advancedRow.hidden && rule.cardCollapsed) card.amrSetCollapsed?.(false);
	});
	renderAdvancedRuleOptions(advancedRow, ctx.app, rule, onFieldChange, ctx.templatesFolder);

	const subSection = body.createDiv({ cls: "amr-subrules" });
	const subToggle = subSection.createEl("button", { cls: "amr-subrules-toggle", attr: { type: "button" } });
	const subToggleLabel = subToggle.createSpan();
	const setSubToggleLabel = () => {
		const count = rule.subRules.length;
		const chevron = count > 0 ? (rule.collapsed ? "▶" : "▼") : "+";
		subToggleLabel.setText(`${chevron} Sub-rule${count === 1 ? "" : "s"} (${count})`);
		subToggle.setAttribute("aria-expanded", String(count > 0 && !rule.collapsed));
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

	const addSubRuleButton = subBody.createEl("button", { cls: "amr-add-button amr-add-button-small", attr: { type: "button" } });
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
