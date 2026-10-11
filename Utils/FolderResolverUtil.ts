import type { MatchStrategy } from "Models/MatchStrategy";
import { TFolder, type App } from "obsidian";

/** "invalid" is never returned by `resolve` - the preview uses it for a destination `normalizeFolderPath` rejects. */
export type FolderMatchType = "exact" | "fuzzy" | "created" | "ambiguous" | "invalid";

export interface FolderResolution {
	path: string;
	matchType: FolderMatchType;
	/** Populated only when matchType === "ambiguous": the competing sibling folder paths. */
	candidates?: string[];
}

export interface FolderResolveOptions {
	fuzzyEnabled: boolean;
	matchStrategy: MatchStrategy;
	/** The folder the note is in now. When several siblings match and the note already sits in (or under) one of them, that one is used. */
	currentFolder?: string;
}

/**
 * Cleans up a computed destination folder before it touches the vault: drops leading,
 * trailing and doubled slashes, "." segments and spaces around each segment. Returns
 * null when the path can't be used safely - it contains a ".." segment (a captured
 * file name or frontmatter value could otherwise climb out of the rule's folder, or
 * out of the vault), still has an unfilled "$1"/"$2" placeholder (the rule's regex has
 * no such group), or is empty once cleaned.
 */
export function normalizeFolderPath(path: string): string | null {
	if (/\$\d/.test(path)) return null;
	const segments = path
		.split("/")
		.map((segment) => segment.trim())
		.filter((segment) => segment !== "" && segment !== ".");
	if (segments.length === 0 || segments.includes("..")) return null;
	return segments.join("/");
}

/** A boundary is the start/end of the name, or any character that isn't a letter or digit in any script (space, -, –, _, ., emoji, etc). "ö" is a letter, so "Gr" doesn't match "Grönsaker". */
function isBoundary(ch: string | undefined): boolean {
	if (ch === undefined) return true;
	return !/[\p{L}\p{N}]/u.test(ch);
}

/** For comparing names: ignores letter case, and Unicode composition (macOS stores "ä" as "a" + a combining mark, NFD; tags and typed text are usually NFC). */
function foldName(name: string): string {
	return name.normalize("NFC").toLowerCase();
}

function matchesStrategy(name: string, code: string, strategy: MatchStrategy): boolean {
	const lowerName = foldName(name);
	const lowerCode = foldName(code);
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
 * 2. Fuzzy matching disabled -> fall back to today's behavior (caller creates the
 *    literal path).
 * 3. Otherwise, walk the path segment by segment: a segment that exists is used as
 *    is; a missing one is matched against the existing sibling folders under the
 *    already-resolved parent with the given strategy. Zero matches -> that segment
 *    and everything below it get created literally. Exactly one match (or exactly
 *    one whose name equals the segment case-insensitively) -> route into it. More
 *    than one match is ambiguous - callers must fail safe (skip the move) - unless
 *    the note already sits in exactly one of them (`currentFolder`).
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

	public resolve(computedPath: string, options: FolderResolveOptions): FolderResolution {
		if (this.isFolder(computedPath)) {
			return { path: computedPath, matchType: "exact" };
		}

		if (!options.fuzzyEnabled) {
			return { path: computedPath, matchType: "created" };
		}

		// Walk the path one segment at a time, so a missing *intermediate* segment (e.g.
		// a sub-rule's "important" under a captured course code "1dl042") is resolved
		// against an existing "1DL042 - Programmering" too, instead of only the last
		// segment being fuzzy-matched and a bare "1dl042/important" getting created.
		const segments = computedPath.split("/").filter((segment) => segment.length > 0);
		if (segments.length === 0) {
			return { path: computedPath, matchType: "created" };
		}

		let current = "";
		let usedFuzzy = false;
		for (let i = 0; i < segments.length; i++) {
			const segment = segments[i];
			const literal = current === "" ? segment : `${current}/${segment}`;
			if (this.isFolder(literal)) {
				current = literal;
				continue;
			}

			const parentFolder = this.getFolder(current);
			let matches = (parentFolder?.children ?? []).filter(
				(child): child is TFolder => child instanceof TFolder && matchesStrategy(child.name, segment, options.matchStrategy),
			);
			if (matches.length > 1) {
				// A sibling whose name is the segment itself (just differently cased) is
				// not ambiguous with "<segment> - Something" - prefer it.
				const sameName = matches.filter((m) => foldName(m.name) === foldName(segment));
				if (sameName.length === 1) matches = sameName;
			}
			if (matches.length > 1 && options.currentFolder != null) {
				// A note already filed in one of the candidates (e.g. by hand) belongs
				// there - don't warn about it on every trigger and sweep.
				const current = options.currentFolder;
				const containing = matches.filter((m) => current === m.path || current.startsWith(`${m.path}/`));
				if (containing.length === 1) matches = containing;
			}

			if (matches.length > 1) {
				return { path: computedPath, matchType: "ambiguous", candidates: matches.map((m) => m.path) };
			}
			if (matches.length === 1) {
				current = matches[0].path;
				usedFuzzy = true;
				continue;
			}

			const rest = segments.slice(i).join("/");
			return { path: current === "" ? rest : `${current}/${rest}`, matchType: "created" };
		}

		return { path: current, matchType: usedFuzzy ? "fuzzy" : "exact" };
	}
}

const folderResolverUtil = FolderResolverUtil.getInstance();
export default folderResolverUtil;
