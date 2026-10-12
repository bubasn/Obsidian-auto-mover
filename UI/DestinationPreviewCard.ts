import type AutoMoverPlugin from "main";
import { MarkdownView, TFile, TFolder, debounce, parseYaml, setIcon, setTooltip } from "obsidian";
import { buildDestinationPreview, collapseSegments, type DestinationPreview, type DestinationTone } from "Utils/DestinationPreviewUtil";
import movingUtil from "Utils/MovingUtil";
import { contextFromNoteText } from "Utils/NoteTextUtil";

const TONE_ICONS: Record<DestinationTone, string> = {
	ok: "folder-check",
	create: "folder-plus",
	blocked: "folder-x",
	excluded: "shield",
};

/**
 * The "Show where a note will go" card: a small panel in the bottom corner of the
 * active note that says which folder the rules would move it to, updated as you type.
 * It is hidden while no rule matches, and for a note that's already in its folder when
 * you open it. Everything is read-only - it never moves a note.
 *
 * It reads the note's text from the editor rather than the metadata cache, so a tag
 * shows up in the preview as soon as it's typed, not after the next save.
 */
export class DestinationPreviewCard {
	private cardEl: HTMLElement | null = null;
	/** The view the card is currently attached to. */
	private view: MarkdownView | null = null;
	/** `file path + destination` the user closed the card for. It reappears once that changes. */
	private dismissedKey: string | null = null;
	/** The note the card was last shown for (the same TFile survives a rename or move). */
	private shownFor: TFile | null = null;

	/** Debounced so typing doesn't rebuild the card on every keystroke. */
	readonly refresh = debounce(() => this.render(), 150, true);

	constructor(private plugin: AutoMoverPlugin) {}

	/** Registers the events that can change the preview. Call once from onload. */
	register(): void {
		const { app } = this.plugin;
		const refresh = () => this.refresh();
		this.plugin.registerEvent(app.workspace.on("active-leaf-change", refresh));
		this.plugin.registerEvent(app.workspace.on("layout-change", refresh));
		this.plugin.registerEvent(app.workspace.on("editor-change", refresh));
		// Properties edited in the properties view, and the plugin's own moves.
		this.plugin.registerEvent(app.metadataCache.on("changed", refresh));
		// A folder created, deleted or renamed changes whether the destination exists.
		this.plugin.registerEvent(app.vault.on("create", refresh));
		this.plugin.registerEvent(app.vault.on("delete", refresh));
		this.plugin.registerEvent(app.vault.on("rename", refresh));
		this.render();
	}

	/** Removes the card and stops a pending refresh. Call from onunload. */
	unload(): void {
		this.refresh.cancel();
		this.detach();
	}

	/** Removes the card from the page. */
	detach(): void {
		this.cardEl?.remove();
		this.cardEl = null;
		this.view?.contentEl.removeClass("amr-dest-host");
		this.view = null;
	}

	private render(): void {
		if (!this.plugin.settings.showDestinationPreview) return this.detach();

		const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
		const file = view?.file;
		if (view == null || !(file instanceof TFile)) return this.detach();

		const preview = this.computePreview(view, file);
		const key = preview ? `${file.path}\n${preview.tone}\n${preview.path}\n${preview.detail}` : null;
		if (preview == null || key === this.dismissedKey) return this.detach();
		// A note that is already filed correctly gets no card when you open it - that
		// would be every note. It's shown only as the follow-up for a note the card was
		// already showing, e.g. right after the note was moved.
		if (preview.inPlace && this.shownFor !== file) return this.detach();
		this.dismissedKey = null;
		this.shownFor = file;

		if (this.view !== view) {
			this.detach();
			this.view = view;
		}
		view.contentEl.addClass("amr-dest-host");
		if (this.cardEl == null || this.cardEl.parentElement !== view.contentEl) {
			this.cardEl?.remove();
			this.cardEl = view.contentEl.createDiv({ attr: { role: "status", "aria-live": "polite" } });
		}
		this.fill(this.cardEl, preview, () => {
			this.dismissedKey = key;
			this.detach();
		});
	}

	private computePreview(view: MarkdownView, file: TFile): DestinationPreview | null {
		const { app, settings } = this.plugin;
		const cache = app.metadataCache.getFileCache(file);
		const ctx = contextFromNoteText(file, view.getViewData(), parseYaml, cache?.frontmatter);
		// Same as MovingUtil: the root folder is "".
		const currentFolder = file.path.slice(0, Math.max(0, file.path.lastIndexOf("/")));
		return buildDestinationPreview(ctx, currentFolder, settings, {
			folderExists: (path) => app.vault.getAbstractFileByPath(path) instanceof TFolder,
			hasNameClash: (folder, name) => movingUtil.hasNameClash(folder, name),
		});
	}

	private fill(card: HTMLElement, preview: DestinationPreview, onDismiss: () => void): void {
		card.empty();
		card.className = `amr-dest-card is-${preview.tone}`;

		const header = card.createDiv({ cls: "amr-dest-header" });
		setIcon(header.createSpan({ cls: "amr-dest-icon" }), TONE_ICONS[preview.tone]);
		header.createSpan({ cls: "amr-dest-headline", text: preview.headline });
		const close = header.createEl("button", { cls: "amr-dest-close", attr: { type: "button", "aria-label": "Hide until the destination changes" } });
		setIcon(close, "x");
		setTooltip(close, "Hide until the destination changes");
		close.addEventListener("click", onDismiss);

		if (preview.segments.length > 0) {
			const crumbs = card.createDiv({ cls: "amr-dest-path", attr: { "aria-label": `Folder: ${preview.path}` } });
			setIcon(crumbs.createSpan({ cls: "amr-dest-root-icon" }), "folder");
			// A folder that doesn't exist is "new" when it will be created, "missing" when it won't.
			const newLabel = preview.tone === "create" ? "new" : "missing";
			collapseSegments(preview.segments).forEach((item, i) => {
				if (i > 0) crumbs.createSpan({ cls: "amr-dest-sep", text: "›", attr: { "aria-hidden": "true" } });
				if ("collapsed" in item) {
					const more = crumbs.createSpan({ cls: "amr-dest-segment is-collapsed", text: "…" });
					setTooltip(more, item.collapsed.join(" › "));
					return;
				}
				const chip = crumbs.createSpan({ cls: item.isNew ? "amr-dest-segment is-new" : "amr-dest-segment", text: item.name });
				if (item.isNew) chip.createSpan({ cls: "amr-dest-new-label", text: newLabel });
			});
			setTooltip(crumbs, preview.path);
		}

		card.createDiv({ cls: "amr-dest-detail", text: preview.detail });
		const meta = card.createDiv({ cls: "amr-dest-meta" });
		meta.createSpan({ text: preview.ruleLabel });
		if (preview.when) meta.createSpan({ text: ` · ${preview.when}` });
	}
}
