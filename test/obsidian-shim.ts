/**
 * Minimal stand-in for the "obsidian" module, backed by real Node fs, rooted at a
 * directory passed in per-test (createTestApp). Implements only what AutoMover's
 * source actually touches - enough to run the real plugin logic against real files
 * without needing the actual Obsidian application.
 */
import * as fs from "node:fs";
import * as path from "node:path";

export class TAbstractFile {
	path: string;
	name: string;

	constructor(relPath: string) {
		this.path = relPath === "" ? "/" : relPath;
		this.name = this.path.split("/").filter(Boolean).pop() ?? "";
	}
}

export class TFile extends TAbstractFile {
	extension: string;
	basename: string;
	stat = { ctime: Date.now(), mtime: Date.now(), size: 0 };

	constructor(relPath: string) {
		super(relPath);
		const dotIdx = this.name.lastIndexOf(".");
		this.extension = dotIdx >= 0 ? this.name.slice(dotIdx + 1) : "";
		this.basename = dotIdx >= 0 ? this.name.slice(0, dotIdx) : this.name;
	}
}

export class TFolder extends TAbstractFile {
	children: TAbstractFile[] = [];
}

export class Notice {
	message: string;
	constructor(message: string, _duration?: number) {
		this.message = message;
	}
}

export function setIcon(parent: HTMLElement, iconId: string): void {
	if (parent && typeof parent.setAttribute === "function") parent.setAttribute("data-icon", iconId);
}

export function setTooltip(el: HTMLElement, tooltip: string, _options?: unknown): void {
	if (el && typeof el.setAttribute === "function") el.setAttribute("title", tooltip);
}

/** Minimal stand-in for Obsidian's popover-suggest base classes, enough to satisfy
 * type-checking/module evaluation for FolderSuggest.ts under test - never actually
 * opened/rendered in tests since SettingsTab.display() is never invoked there. */
export abstract class PopoverSuggest<T> {
	app: App;
	constructor(app: App, _scope?: unknown) {
		this.app = app;
	}
	open(): void {}
	close(): void {}
	abstract renderSuggestion(value: T, el: HTMLElement): void;
	abstract selectSuggestion(value: T, evt: MouseEvent | KeyboardEvent): void;
}

export abstract class AbstractInputSuggest<T> extends PopoverSuggest<T> {
	limit = 100;
	inputEl: HTMLInputElement | HTMLDivElement;
	private selectCallback?: (value: T, evt: MouseEvent | KeyboardEvent) => unknown;

	constructor(app: App, inputEl: HTMLInputElement | HTMLDivElement) {
		super(app);
		this.inputEl = inputEl;
	}

	setValue(value: string): void {
		(this.inputEl as HTMLInputElement).value = value;
	}

	getValue(): string {
		return (this.inputEl as HTMLInputElement).value ?? "";
	}

	abstract getSuggestions(query: string): T[] | Promise<T[]>;

	onSelect(callback: (value: T, evt: MouseEvent | KeyboardEvent) => unknown): this {
		this.selectCallback = callback;
		return this;
	}
}

export interface FileCache {
	tags?: { tag: string }[];
	frontmatter?: Record<string, unknown>;
}

export function getAllTags(cache: FileCache): string[] | null {
	const tags = new Set<string>();
	for (const t of cache.tags ?? []) tags.add(t.tag);
	const fmTags = cache.frontmatter?.tags;
	if (Array.isArray(fmTags)) {
		for (const t of fmTags) tags.add(String(t).startsWith("#") ? String(t) : `#${t}`);
	} else if (typeof fmTags === "string" && fmTags !== "") {
		tags.add(fmTags.startsWith("#") ? fmTags : `#${fmTags}`);
	}
	return tags.size > 0 ? Array.from(tags) : null;
}

export class Vault {
	constructor(private basePath: string) {}

	private abs(relPath: string): string {
		const normalized = relPath.replace(/^\/+/, "");
		return path.join(this.basePath, normalized);
	}

	getRoot(): TFolder {
		return this.buildFolder("");
	}

	private buildFolder(relPath: string): TFolder {
		const folder = new TFolder(relPath);
		const absPath = this.abs(relPath);
		const entries = fs.existsSync(absPath) ? fs.readdirSync(absPath, { withFileTypes: true }) : [];
		for (const entry of entries) {
			if (entry.name.startsWith(".")) continue;
			const childRel = relPath ? `${relPath}/${entry.name}` : entry.name;
			folder.children.push(entry.isDirectory() ? this.buildFolder(childRel) : new TFile(childRel));
		}
		return folder;
	}

	getAbstractFileByPath(relPath: string): TAbstractFile | null {
		const normalized = relPath.replace(/^\/+/, "");
		if (normalized === "") return this.getRoot();
		const absPath = this.abs(normalized);
		if (!fs.existsSync(absPath)) return null;
		return fs.statSync(absPath).isDirectory() ? this.buildFolder(normalized) : new TFile(normalized);
	}

	getFiles(): TFile[] {
		const files: TFile[] = [];
		const walk = (folder: TFolder) => {
			for (const child of folder.children) {
				if (child instanceof TFolder) walk(child);
				else files.push(child as TFile);
			}
		};
		walk(this.getRoot());
		return files;
	}

	async createFolder(relPath: string): Promise<TFolder> {
		fs.mkdirSync(this.abs(relPath));
		return this.buildFolder(relPath);
	}

	async create(relPath: string, data: string): Promise<TFile> {
		if (fs.existsSync(this.abs(relPath))) throw new Error("File already exists.");
		fs.writeFileSync(this.abs(relPath), data, "utf8");
		return new TFile(relPath);
	}

	async modify(file: TAbstractFile, data: string): Promise<void> {
		fs.writeFileSync(this.abs(file.path), data, "utf8");
	}

	async read(file: TAbstractFile): Promise<string> {
		return fs.readFileSync(this.abs(file.path), "utf8");
	}

	async rename(file: TAbstractFile, newPath: string): Promise<void> {
		// Like Obsidian, never overwrite: fs.renameSync would silently replace the target.
		if (fs.existsSync(this.abs(newPath))) throw new Error("Destination file already exists!");
		fs.renameSync(this.abs(file.path), this.abs(newPath));
		file.path = newPath;
		file.name = newPath.split("/").filter(Boolean).pop() ?? "";
	}

	on(..._args: unknown[]): unknown {
		return {};
	}
}

type Handler = (...args: any[]) => unknown;

export interface App {
	vault: Vault;
	fileManager: { renameFile(file: TAbstractFile, newPath: string): Promise<void> };
	metadataCache: { getFileCache(file: TFile): FileCache | null; on: (...args: unknown[]) => unknown };
	workspace: {
		on: (...args: unknown[]) => unknown;
		trigger: (...args: unknown[]) => unknown;
	};
	plugins?: { plugins: Record<string, unknown> };
	/** Test-only: every handler registered through vault/workspace/metadataCache `.on(name, cb)`, keyed "<source>:<name>". See `emit`. */
	handlers: Map<string, Handler[]>;
}

/** Test-only: fires every handler the plugin registered for `source`'s `name` event, and waits for any async ones. */
export async function emit(app: App, source: "vault" | "workspace" | "metadataCache", name: string, ...args: unknown[]): Promise<void> {
	await Promise.all((app.handlers.get(`${source}:${name}`) ?? []).map((handler) => handler(...args)));
}

export function createTestApp(
	basePath: string,
	fileCaches: Map<string, FileCache> = new Map(),
	plugins: Record<string, unknown> = {},
): App {
	const vault = new Vault(basePath);
	const handlers = new Map<string, Handler[]>();
	const recorder = (source: string) => (name: string, cb: Handler) => {
		const key = `${source}:${name}`;
		handlers.set(key, [...(handlers.get(key) ?? []), cb]);
		return {};
	};
	vault.on = recorder("vault") as Vault["on"];
	return {
		vault,
		handlers,
		// The shim has no link index to rewrite, so this is just vault.rename under a
		// different name - enough to exercise callers that now use fileManager.renameFile.
		fileManager: { renameFile: (file, newPath) => vault.rename(file, newPath) },
		metadataCache: {
			getFileCache: (file: TFile) => fileCaches.get(file.path) ?? null,
			on: recorder("metadataCache"),
		},
		workspace: {
			on: recorder("workspace"),
			trigger: () => {},
		},
		plugins: { plugins },
	};
}

export class Plugin {
	app: App;
	manifest: unknown;

	constructor(app: App, manifest: unknown) {
		this.app = app;
		this.manifest = manifest;
	}

	async loadData(): Promise<unknown> {
		return {};
	}

	async saveData(_data: unknown): Promise<void> {}

	addCommand(_cmd: unknown): void {}

	addRibbonIcon(_icon: string, _title: string, _cb: () => void): void {}

	addSettingTab(_tab: unknown): void {}

	registerEvent(_ref: unknown): void {}
}

// Minimal UI stubs - sufficient to construct Settings/SettingsTab.ts if ever imported
// by a test, though logic tests generally exercise Models/Utils/main.ts directly.
export class PluginSettingTab {
	app: App;
	containerEl: HTMLElement = typeof document !== "undefined" ? document.createElement("div") : ({} as HTMLElement);

	constructor(app: App, _plugin: unknown) {
		this.app = app;
	}
}

export class Setting {
	constructor(_containerEl: unknown) {}
	setName() {
		return this;
	}
	setDesc() {
		return this;
	}
	setHeading() {
		return this;
	}
	setClass() {
		return this;
	}
	addButton(cb: (btn: any) => void) {
		cb({ setButtonText: () => this, onClick: () => this });
		return this;
	}
	addToggle(cb: (toggle: any) => void) {
		cb({ setValue: () => this, onChange: () => this });
		return this;
	}
	addText(cb: (text: any) => void) {
		cb({ setDisabled: () => this, setValue: () => this, setPlaceholder: () => this, onChange: () => this });
		return this;
	}
	addDropdown(cb: (dropdown: any) => void) {
		cb({ addOption: () => this, setValue: () => this, onChange: () => this });
		return this;
	}
}
