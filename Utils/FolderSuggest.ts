import { AbstractInputSuggest, TFolder, type App } from "obsidian";

/**
 * Attaches vault-folder autocomplete to a plain <input>. Typing filters on any part
 * of the folder's path (not just a prefix) so a nested folder can be found by its
 * leaf name. Selecting a suggestion fills the input and calls `onChoose` directly -
 * we don't rely on the input's native "change" event firing, since setting `.value`
 * programmatically doesn't trigger it.
 */
export function attachFolderSuggest(app: App, inputEl: HTMLInputElement, onChoose: (path: string) => void): void {
	class FolderInputSuggest extends AbstractInputSuggest<TFolder> {
		getSuggestions(query: string): TFolder[] {
			const folders: TFolder[] = [];
			const collect = (folder: TFolder) => {
				for (const child of folder.children) {
					if (child instanceof TFolder) {
						folders.push(child);
						collect(child);
					}
				}
			};
			collect(app.vault.getRoot());

			const lowerQuery = query.trim().toLowerCase();
			const matches = lowerQuery === "" ? folders : folders.filter((f) => f.path.toLowerCase().includes(lowerQuery));
			return matches.sort((a, b) => a.path.localeCompare(b.path)).slice(0, 200);
		}

		renderSuggestion(folder: TFolder, el: HTMLElement): void {
			el.setText(folder.path);
		}

		selectSuggestion(folder: TFolder): void {
			this.setValue(folder.path);
			this.close();
			onChoose(folder.path);
		}
	}

	new FolderInputSuggest(app, inputEl);
}
