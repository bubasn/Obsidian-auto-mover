/** Small accessibility helpers shared by the settings UI. */

let nextId = 0;

/** Gives `control` an id (if it has none) and points `label` at it, so clicking the label focuses the field and screen readers announce the label. */
export function linkLabel(label: HTMLLabelElement, control: HTMLElement): void {
	if (control.id === "") control.id = `amr-field-${++nextId}`;
	label.htmlFor = control.id;
}

/** Creates a `.amr-field-label` label for `control`. */
export function createFieldLabel(container: HTMLElement, text: string, control?: HTMLElement): HTMLLabelElement {
	const label = container.createEl("label", { text, cls: "amr-field-label" });
	if (control) linkLabel(label, control);
	return label;
}

/**
 * A text-style action ("Type regex instead") that is a real <button>, so it can be
 * reached with Tab and pressed with Enter/Space, unlike the clickable <span> it replaces.
 */
export function createLinkButton(container: HTMLElement, text: string, onClick: () => void): HTMLButtonElement {
	const button = container.createEl("button", { cls: "amr-mode-link", text, attr: { type: "button" } });
	button.addEventListener("click", onClick);
	return button;
}
