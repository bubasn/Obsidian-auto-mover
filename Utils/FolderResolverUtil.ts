import type { MatchStrategy } from "Models/MatchStrategy";
import { TFolder, type App } from "obsidian";

export type FolderMatchType = "exact" | "fuzzy" | "created" | "ambiguous";

export interface FolderResolution {
	path: string;
	matchType: FolderMatchType;
	/** Populated only when matchType === "ambiguous": the competing sibling folder paths. */
	candidates?: string[];
}

export interface FolderResolveOptions {
	fuzzyEnabled: boolean;
	matchStrategy: MatchStrategy;
}

/** A boundary is the start/end of the name, or any non-alphanumeric character (space, -, --, _, ., etc). */
function isBoundary(ch: string | undefined): boolean {
	if (ch === undefined) return true;
	return !/[a-zA-Z0-9]/.test(ch);
}

function matchesStrategy(name: string, code: string, strategy: MatchStrategy): boolean {
	const lowerName = name.toLowerCase();
	const lowerCode = code.toLowerCase();
	if (lowerCode === "") return false;

	switch (strategy) {
		case "exact":
			return lowerName === lowerCode;
		case "startsWith": {
			if (!lowerName.startsWith(lowerCode)) return false;
			return isBoundary(lowerName[lowerCode.length]);
		}
		case "endsWith": {
			if (!lowerName.endsWith(lowerCode)) return false;
			return isBoundary(lowerName[lowerName.length - lowerCode.length - 1]);
		}
		case "contains": {
			let fromIndex = 0;
			for (;;) {
				const idx = lowerName.indexOf(lowerCode, fromIndex);
				if (idx === -1) return false;
				const before = idx === 0 ? undefined : lowerName[idx - 1];
				const after = lowerName[idx + lowerCode.length];
				if (isBoundary(before) && isBoundary(after)) return true;
				fromIndex = idx + 1;
			}
		}
	}
}

/**
 * Shared folder-destination resolver used by moving rules, tag rules, and project
 * rules alike: resolves a rule's computed destination path to an existing folder
 * when possible, instead of always creating the literal path.
 *
 * Resolution order:
 * 1. Exact path already exists -> use it.
 * 2. Fuzzy matching disabled, or the parent folder doesn't exist yet -> fall back
 *    to today's behavior (caller creates the literal path).
 * 3. Otherwise, look for existing sibling folders under the parent whose name
 *    matches the final path segment under the given strategy. Zero matches -> the
 *    literal path gets created. Exactly one match -> route into it. More than one
 *    match is ambiguous - callers must fail safe (skip the move) rather than guess.
 */
class FolderResolverUtil {
	private static instance: FolderResolverUtil;
	private app!: App;

	private constructor() {}

	public static getInstance(): FolderResolverUtil {
		if (!FolderResolverUtil.instance) {
			FolderResolverUtil.instance = new FolderResolverUtil();
		}
		return FolderResolverUtil.instance;
	}

	public init(app: App): void {
		this.app = app;
	}

	private isFolder(path: string): boolean {
		return this.app.vault.getAbstractFileByPath(path) instanceof TFolder;
	}

	private getFolder(path: string): TFolder | null {
		if (path === "" || path === "/") return this.app.vault.getRoot();
		const abstractFile = this.app.vault.getAbstractFileByPath(path);
		return abstractFile instanceof TFolder ? abstractFile : null;
	}

	private splitParentAndLeaf(computedPath: string): { parentPath: string; leaf: string } {
		const segments = computedPath.split("/").filter((segment) => segment.length > 0);
		const leaf = segments.pop() ?? "";
		return { parentPath: segments.join("/"), leaf };
	}

	public resolve(computedPath: string, options: FolderResolveOptions): FolderResolution {
		if (this.isFolder(computedPath)) {
			return { path: computedPath, matchType: "exact" };
		}

		if (!options.fuzzyEnabled) {
			return { path: computedPath, matchType: "created" };
		}

		const { parentPath, leaf } = this.splitParentAndLeaf(computedPath);
		const parentFolder = this.getFolder(parentPath);
		if (parentFolder == null || leaf === "") {
			return { path: computedPath, matchType: "created" };
		}

		const matches = parentFolder.children.filter(
			(child): child is TFolder =>
				child instanceof TFolder && matchesStrategy(child.name, leaf, options.matchStrategy),
		);

		if (matches.length === 0) {
			return { path: computedPath, matchType: "created" };
		}
		if (matches.length === 1) {
			return { path: matches[0].path, matchType: "fuzzy" };
		}
		return {
			path: computedPath,
			matchType: "ambiguous",
			candidates: matches.map((m) => m.path),
		};
	}
}

const folderResolverUtil = FolderResolverUtil.getInstance();
export default folderResolverUtil;
