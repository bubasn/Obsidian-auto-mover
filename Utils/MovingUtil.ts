import type { MatchStrategy } from "Models/MatchStrategy";
import folderResolverUtil, { normalizeFolderPath } from "Utils/FolderResolverUtil";
import loggerUtil from "Utils/LoggerUtil";
import templaterUtil from "Utils/TemplaterUtil";
import { TFile, TFolder } from "obsidian";
import type { App } from "obsidian";

export type MoveOutcome = "moved" | "no_op" | "duplicate" | "invalid_path" | "error" | "ambiguous" | "folder_missing";

export interface MoveFileOptions {
	/** Whether fuzzy folder matching should be attempted at all. Defaults to false (exact-path/create-if-missing). */
	fuzzyMatching?: boolean;
	/** Strategy used to match an existing sibling folder when the exact destination doesn't exist. */
	matchStrategy?: MatchStrategy;
	/** Whether a missing destination folder may be created. Defaults to true (today's behavior) - false skips the move instead, fail-safe, same as an ambiguous fuzzy match. */
	autoCreateFolders?: boolean;
	/** Template applied (as a folder note) only when this move causes a brand-new folder to be created. */
	templatePath?: string;
	/** Whether an ambiguous-fuzzy-match skip should also raise a Notice, not just a console warning. Defaults to false. */
	notifyOnSkip?: boolean;
}

class MovingUtil {
	private static instance: MovingUtil;
	private app: App;
	/** Tail of the move queue - see moveFile. */
	private queue: Promise<unknown> = Promise.resolve();
	/** Paths this util is moving files to. Their vault "rename" events are the plugin's own, not the user's. */
	private ownMoves = new Set<string>();

	private constructor() {}

	public static getInstance(): MovingUtil {
		if (!MovingUtil.instance) {
			MovingUtil.instance = new MovingUtil();
		}
		return MovingUtil.instance;
	}

	public init(app: App): void {
		this.app = app;
		folderResolverUtil.init(app);
	}

	public isFile(path: string): boolean {
		const file = this.app.vault.getAbstractFileByPath(path);
		return file instanceof TFile;
	}

	public isFolder(path: string): boolean {
		return this.app.vault.getAbstractFileByPath(path) instanceof TFolder;
	}

	/** True (once) if a "rename" event for `path` comes from one of this util's own moves. */
	public consumeOwnMove(path: string): boolean {
		return this.ownMoves.delete(path);
	}

	/**
	 * Moves are run one at a time. The file-open/modify triggers and the timer sweep
	 * can all fire for overlapping files, and each move is check-then-act (does the
	 * folder exist, does the folder note exist, is the file already there) - run
	 * concurrently, two moves into the same new folder both saw it missing and both
	 * created the folder note, and a second move of the same file re-ran a rename
	 * that had already happened.
	 */
	public moveFile(file: TFile, newPath: string, options: MoveFileOptions = {}): Promise<MoveOutcome> {
		const run = this.queue.then(() => this.moveFileNow(file, newPath, options));
		this.queue = run.catch(() => undefined);
		return run;
	}

	private async moveFileNow(file: TFile, requestedPath: string, options: MoveFileOptions): Promise<MoveOutcome> {
		const newPath = normalizeFolderPath(requestedPath);
		if (newPath == null) {
			loggerUtil.error(`"${file.path}" not moved - "${requestedPath}" is not a usable destination folder (empty, contains "..", or has an unfilled $1/$2).`);
			return "invalid_path";
		}
		const resolution = folderResolverUtil.resolve(newPath, {
			fuzzyEnabled: options.fuzzyMatching === true,
			matchStrategy: options.matchStrategy ?? "startsWith",
			currentFolder: file.path.slice(0, Math.max(0, file.path.lastIndexOf("/"))),
		});

		if (resolution.matchType === "ambiguous") {
			const message = `"${file.path}" not moved - ambiguous folder match for "${newPath}" (${(resolution.candidates ?? []).join(", ")})`;
			if (options.notifyOnSkip) {
				loggerUtil.warnNotice(message);
			} else {
				loggerUtil.warn(message);
			}
			return "ambiguous";
		}

		loggerUtil.debug(
			`Resolved destination for "${file.path}": requested "${newPath}" -> matchType="${resolution.matchType}", chose "${resolution.path}"`,
		);

		const destinationFolder = resolution.path;
		const targetPath = `${destinationFolder}/${file.name}`;

		if (file.path === targetPath) {
			return "no_op";
		}

		if (this.hasNameClash(destinationFolder, file.name)) {
			loggerUtil.debug(`Duplicate at "${targetPath}", skipping "${file.path}"`);
			return "duplicate";
		}

		const folderWasMissing = !this.isFolder(destinationFolder);
		// What this move created, so a failed rename can remove it again.
		const createdPaths: string[] = [];
		if (folderWasMissing) {
			if (options.autoCreateFolders === false) {
				loggerUtil.debug(`"${file.path}" not moved - destination folder "${destinationFolder}" doesn't exist and auto-create is off.`);
				return "folder_missing";
			}
			const created = await this.createMissingFolders(destinationFolder, createdPaths);
			if (!created) {
				await this.removeCreated(createdPaths);
				loggerUtil.error(`Could not create destination folder "${destinationFolder}"`);
				return "invalid_path";
			}
		}

		// A note named like its new folder ("1DL777.md" into ".../1DL777") *is* that
		// folder's note - creating one from the template first would take its path, and
		// the move itself would then fail on the name collision. Compared ignoring case,
		// since "C400.md" and "c400.md" are the same file on macOS/Windows.
		const isOwnFolderNote = file.name.toLowerCase() === `${destinationFolder.split("/").pop()}.md`.toLowerCase();
		if (folderWasMissing && resolution.matchType === "created" && options.templatePath && !isOwnFolderNote) {
			const notePath = await templaterUtil.createFolderNote(destinationFolder, options.templatePath);
			if (notePath != null) createdPaths.push(notePath);
		}

		try {
			// fileManager.renameFile (not vault.rename) so links/embeds pointing at this
			// file elsewhere in the vault get rewritten to the new path instead of breaking.
			this.ownMoves.add(targetPath);
			await this.app.fileManager.renameFile(file, targetPath);
			return "moved";
		} catch (e) {
			this.ownMoves.delete(targetPath);
			loggerUtil.error(`Failed to move "${file.path}" -> "${targetPath}": ${e}`);
			await this.removeCreated(createdPaths);
			return "error";
		}
	}

	/** Deletes what a failed move created, newest first. A folder is only removed while it is still empty. */
	private async removeCreated(paths: string[]): Promise<void> {
		for (const path of [...paths].reverse()) {
			const item = this.app.vault.getAbstractFileByPath(path);
			if (item == null || (item instanceof TFolder && item.children.length > 0)) continue;
			try {
				await this.app.vault.delete(item);
			} catch (e) {
				loggerUtil.debug(`Could not remove "${path}" after the failed move: ${e}`);
			}
		}
	}

	/** Is `name` already taken in `folderPath`? Ignores letter case: on macOS/Windows "Note.md" and "note.md" are the same file, and the rename would fail. Also used by the destination preview. */
	public hasNameClash(folderPath: string, name: string): boolean {
		if (this.app.vault.getAbstractFileByPath(`${folderPath}/${name}`)) return true;
		const folder = this.app.vault.getAbstractFileByPath(folderPath);
		const lower = name.toLowerCase();
		return folder instanceof TFolder && folder.children.some((child) => child.name.toLowerCase() === lower);
	}

	private splitPath(path: string): string[] {
		return path.split("/");
	}

	/** Creates every missing folder along `path`, adding each one it created to `created`. */
	private async createMissingFolders(path: string, created: string[]): Promise<boolean> {
		const splitPath = this.splitPath(path);
		let currentPath = "";
		for (const folder of splitPath) {
			currentPath += folder;
			if (!this.isFolder(currentPath)) {
				try {
					await this.app.vault.createFolder(currentPath);
					created.push(currentPath);
				} catch (e) {
					// Swallow and fall through to the isFolder(path) check below - e.g. the
					// folder now exists already (created by another call in between), in
					// which case this is a false alarm; any other failure is reflected by
					// isFolder(path) still being false, and reported by the caller.
					loggerUtil.debug(`createFolder("${currentPath}") failed, continuing: ${e}`);
				}
			}
			currentPath += "/";
		}
		return this.isFolder(path);
	}
}

const movingUtil = MovingUtil.getInstance();
export default movingUtil;
