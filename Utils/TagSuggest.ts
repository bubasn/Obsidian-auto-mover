import { AbstractInputSuggest, getAllTags, type App } from "obsidian";

/**
 * Attaches autocomplete of the vault's *existing* tags to a plain <input> - a bonus
 * on top of what was asked for, matching the "type-ahead instead of having to
 * remember exact spelling" idea applied to tag patterns too. Since Obsidian doesn't
 * expose a typed "all tags" API on MetadataCache, this scans every file's cache once
 * per keystroke; fine for a settings screen, not meant for a hot path.
 */
export function attachTagSuggest(app: App, inputEl: HTMLInputElement, onChoose: (tag: string) => void): void {
	class TagInputSuggest extends AbstractInputSuggest<string> {
		getSuggestions(query: string): string[] {
			const tags = new Set<string>();
			for (const file of app.vault.getFiles()) {
				const cache = app.metadataCache.getFileCache(file);
				if (cache == null) continue;
				for (const tag of getAllTags(cache) ?? []) tags.add(tag);
			}

			const lowerQuery = query.trim().toLowerCase();
			const all = Array.from(tags).sort((a, b) => a.localeCompare(b));
			const matches = lowerQuery === "" ? all : all.filter((t) => t.toLowerCase().includes(lowerQuery));
			return matches.slice(0, 200);
		}

		renderSuggestion(tag: string, el: HTMLElement): void {
			el.setText(tag);
		}

		selectSuggestion(tag: string): void {
			this.setValue(tag);
			this.close();
			onChoose(tag);
		}
	}

	new TagInputSuggest(app, inputEl);
}
