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

/** Enough of MarkdownView for the destination preview: a file, a content element and the editor text. */
export class MarkdownView {
	file: TFile | null;
	contentEl: HTMLElement;
	private data: string;

	constructor(file: TFile | null, data = "") {
		this.file = file;
		this.data = data;
		this.contentEl = typeof document !== "undefined" ? document.createElement("div") : ({} as HTMLElement);
	}

	getViewData(): string {
		return this.data;
	}

	/** Test-only: what the user has typed so far. */
	setViewData(data: string): void {
		this.data = data;
	}
}

/** Runs the function straight away, so tests don't wait on timers. */
export function debounce<T extends unknown[]>(fn: (...args: T) => unknown, _wait?: number, _resetTimer?: boolean) {
	const run = (...args: T) => {
		fn(...args);
		return run;
	};
	run.cancel = () => run;
	run.run = () => undefined;
	return run;
}

/**
 * A tiny YAML subset - "key: value", "key: [a, b]" and "- item" lists - which is all the
 * frontmatter in the tests uses. Throws on a line it can't read, like a half-typed one.
 */
export function parseYaml(yaml: string): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	let listKey: string | null = null;
	for (const line of yaml.split(/\r?\n/)) {
		if (line.trim() === "") continue;
		const item = /^\s+-\s*(.*)$/.exec(line) ?? /^-\s*(.*)$/.exec(line);
		if (item && listKey != null) {
			(out[listKey] as unknown[]).push(item[1].trim());
			continue;
		}
		const pair = /^([^:\s][^:]*):\s*(.*)$/.exec(line);
		if (!pair) throw new Error(`Can't parse YAML line: ${line}`);
		const [, key, value] = pair;
		if (value === "") {
			out[key] = [];
			listKey = key;
		} else if (/^\[.*\]$/.test(value)) {
			out[key] = value.slice(1, -1).split(",").map((v) => v.trim()).filter(Boolean);
			listKey = null;
		} else {
			out[key] = value;
			listKey = null;
		}
	}
	return out;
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

	async delete(file: TAbstractFile, _force?: boolean): Promise<void> {
		const absPath = this.abs(file.path);
		if (fs.statSync(absPath).isDirectory()) fs.rmdirSync(absPath); // throws if not empty
		else fs.unlinkSync(absPath);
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
		/** Test-only: the view getActiveViewOfType returns. */
		activeView: unknown;
		getActiveViewOfType<T>(type: new (...args: never[]) => T): T | null;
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
			activeView: null,
			getActiveViewOfType<T>(type: new (...args: never[]) => T): T | null {
				return this.activeView instanceof type ? (this.activeView as T) : null;
			},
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

// UI stubs. The logic tests never touch these. test/SettingsTab.test.ts runs under
// happy-dom, where installDomHelpers() adds Obsidian's HTMLElement helpers
// (createEl/createDiv/empty/setText/...) so the real settings tab can be rendered.
type DomInfo = string | { cls?: string | string[]; text?: string; attr?: Record<string, string>; value?: string; type?: string };

function applyInfo(el: HTMLElement, info?: DomInfo): void {
	if (info == null) return;
	if (typeof info === "string") {
		el.className = info;
		return;
	}
	if (info.cls) el.className = Array.isArray(info.cls) ? info.cls.join(" ") : info.cls;
	if (info.text != null) el.textContent = info.text;
	for (const [k, v] of Object.entries(info.attr ?? {})) el.setAttribute(k, v);
	if (info.value != null) (el as HTMLInputElement).value = info.value;
	if (info.type != null) (el as HTMLInputElement).type = info.type;
}

export function installDomHelpers(): void {
	if (typeof HTMLElement === "undefined") return;
	const proto = HTMLElement.prototype as any;
	if (proto.createEl) return;
	proto.createEl = function (tag: string, info?: DomInfo) {
		const el = document.createElement(tag);
		applyInfo(el, info);
		this.appendChild(el);
		return el;
	};
	proto.createDiv = function (info?: DomInfo) {
		return this.createEl("div", info);
	};
	proto.createSpan = function (info?: DomInfo) {
		return this.createEl("span", info);
	};
	proto.empty = function () {
		while (this.firstChild) this.removeChild(this.firstChild);
	};
	proto.setText = function (text: string) {
		this.textContent = text;
	};
	proto.addClass = function (...cls: string[]) {
		this.classList.add(...cls);
	};
	proto.removeClass = function (...cls: string[]) {
		this.classList.remove(...cls);
	};
	proto.toggleVisibility = function (visible: boolean) {
		this.hidden = !visible;
	};
	(globalThis as any).createFragment = (cb: (el: HTMLElement) => void) => {
		const el = document.createElement("div");
		cb(el);
		return el;
	};
}

export class PluginSettingTab {
	app: App;
	containerEl: HTMLElement = typeof document !== "undefined" ? document.createElement("div") : ({} as HTMLElement);

	constructor(app: App, _plugin: unknown) {
		this.app = app;
	}
}

export class Setting {
	settingEl: HTMLElement;
	nameEl: HTMLElement;
	descEl: HTMLElement;
	controlEl: HTMLElement;

	constructor(containerEl: HTMLElement) {
		const real = typeof document !== "undefined" && containerEl instanceof HTMLElement;
		this.settingEl = real ? document.createElement("div") : ({} as HTMLElement);
		this.nameEl = real ? document.createElement("div") : ({} as HTMLElement);
		this.descEl = real ? document.createElement("div") : ({} as HTMLElement);
		this.controlEl = real ? document.createElement("div") : ({} as HTMLElement);
		if (real) {
			this.settingEl.className = "setting-item";
			this.nameEl.className = "setting-item-name";
			this.descEl.className = "setting-item-description";
			this.controlEl.className = "setting-item-control";
			this.settingEl.append(this.nameEl, this.descEl, this.controlEl);
			containerEl.appendChild(this.settingEl);
		}
	}
	setName(name: string) {
		this.nameEl.textContent = name;
		return this;
	}
	setDesc(desc: string) {
		this.descEl.textContent = desc;
		return this;
	}
	setHeading() {
		this.settingEl.classList?.add("setting-item-heading");
		return this;
	}
	setClass(cls: string) {
		this.settingEl.classList?.add(cls);
		return this;
	}
	private control<T extends HTMLElement>(tag: string): T {
		const el = (typeof document !== "undefined" ? document.createElement(tag) : {}) as T;
		this.controlEl.appendChild?.(el);
		return el;
	}
	addButton(cb: (btn: any) => void) {
		const buttonEl = this.control<HTMLButtonElement>("button");
		const api: any = {
			buttonEl,
			setButtonText: (t: string) => ((buttonEl.textContent = t), api),
			setCta: () => api,
			onClick: (fn: () => void) => (buttonEl.addEventListener?.("click", fn), api),
		};
		cb(api);
		return this;
	}
	addToggle(cb: (toggle: any) => void) {
		const toggleEl = this.control<HTMLInputElement>("input");
		toggleEl.type = "checkbox";
		const api: any = {
			toggleEl,
			setValue: (v: boolean) => ((toggleEl.checked = v), api),
			onChange: (fn: (v: boolean) => void) => (toggleEl.addEventListener?.("change", () => fn(toggleEl.checked)), api),
		};
		cb(api);
		return this;
	}
	addText(cb: (text: any) => void) {
		const inputEl = this.control<HTMLInputElement>("input");
		const api: any = {
			inputEl,
			setDisabled: (d: boolean) => ((inputEl.disabled = d), api),
			setValue: (v: string) => ((inputEl.value = v), api),
			setPlaceholder: (v: string) => ((inputEl.placeholder = v), api),
			onChange: (fn: (v: string) => void) => (inputEl.addEventListener?.("input", () => fn(inputEl.value)), api),
		};
		cb(api);
		return this;
	}
	addDropdown(cb: (dropdown: any) => void) {
		const selectEl = this.control<HTMLSelectElement>("select");
		const api: any = {
			selectEl,
			addOption: (value: string, text: string) => {
				const option = document.createElement("option");
				option.value = value;
				option.textContent = text;
				selectEl.appendChild(option);
				return api;
			},
			setValue: (v: string) => ((selectEl.value = v), api),
			onChange: (fn: (v: string) => void) => (selectEl.addEventListener?.("change", () => fn(selectEl.value)), api),
		};
		cb(api);
		return this;
	}
}
