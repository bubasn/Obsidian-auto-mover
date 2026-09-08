import { AbstractInputSuggest, TFile, type App } from "obsidian";

export interface FileSuggestOptions {
	/** Lowercase, no dot. Restricts which files show up - defaults to markdown notes, since that's the only thing a folder-note template can be. */
	extensions?: string[];
	/** When set, only files inside this vault folder (recursively) are suggested. */
	restrictToFolder?: string;
}

/**
 * Attaches vault-file autocomplete to a plain <input>, e.g. for picking a folder-note
 * template. Matches on any part of the path, not just a prefix.
 */
export function attachFileSuggest(app: App, inputEl: HTMLInputElement, onChoose: (path: string) => void, options: FileSuggestOptions = {}): void {
	const extensions = options.extensions ?? ["md"];
	const folderPrefix = options.restrictToFolder?.trim().replace(/^\/+|\/+$/g, "") || "";

	class FileInputSuggest extends AbstractInputSuggest<TFile> {
		getSuggestions(query: string): TFile[] {
			const lowerQuery = query.trim().toLowerCase();
			let files = app.vault.getFiles().filter((f) => extensions.length === 0 || extensions.includes(f.extension.toLowerCase()));
			if (folderPrefix !== "") files = files.filter((f) => f.path === folderPrefix || f.path.startsWith(`${folderPrefix}/`));
			const matches = lowerQuery === "" ? files : files.filter((f) => f.path.toLowerCase().includes(lowerQuery));
			return matches.sort((a, b) => a.path.localeCompare(b.path)).slice(0, 200);
		}

		renderSuggestion(file: TFile, el: HTMLElement): void {
			el.setText(file.path);
		}

		selectSuggestion(file: TFile): void {
			this.setValue(file.path);
			this.close();
			onChoose(file.path);
		}
	}

	new FileInputSuggest(app, inputEl);
}
