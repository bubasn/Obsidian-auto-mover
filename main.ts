import settingsIO from "IO/SettingsIO";
import * as Settings from "Settings/Settings";
import { SettingsTab } from "Settings/SettingsTab";
import { DestinationPreviewCard } from "UI/DestinationPreviewCard";
import loggerUtil from "Utils/LoggerUtil";
import movingUtil, { type MoveOutcome } from "Utils/MovingUtil";
import ruleEngineUtil from "Utils/RuleEngineUtil";
import templaterUtil from "Utils/TemplaterUtil";
import timerUtil from "Utils/TimerUtil";
import * as obsidian from "obsidian";
import type { NoteContext } from "Utils/MatcherUtil";

declare module "obsidian" {
	interface Workspace {
		on(name: "AutoMover:automatic-moving-update", callback: () => void, ctx?: unknown): EventRef;
	}
}

/**
 * "moved"/"no_op" are deliberately absent here - "moved" gets its own "Moved N files to
 * ..." Notice (with a destination), and "no_op" never needs a Notice at all. "ambiguous"
 * is also absent - MovingUtil already raises its own detailed Notice (which folders
 * conflicted) for that outcome, so adding a second, vaguer one here would just double up
 * the banner for the same event. Every label here is only ever shown when
 * `settings.notifyOnSkip` is on.
 */
const OUTCOME_LABELS: Partial<Record<MoveOutcome, string>> = {
	duplicate: "not moved - duplicate name",
	invalid_path: "failed to move",
	error: "failed to move",
	folder_missing: "skipped - destination folder missing",
};

interface MoveAttemptResult {
	outcome: MoveOutcome;
	/** The folder the note actually ended up in - only meaningful when `outcome === "moved"`. */
	destinationFolder?: string;
}

export default class AutoMoverPlugin extends obsidian.Plugin {
	settings: Settings.AutoMoverSettings;
	/** data.json exists but couldn't be read. The defaults are used, and saving is off so the file isn't silently replaced. An Import turns saving back on. */
	settingsUnreadable = false;
	/** The "Show where a note will go" card in the open note. */
	destinationPreview: DestinationPreviewCard;

	async onload() {
		movingUtil.init(this.app);
		templaterUtil.init(this.app);
		settingsIO.init(this.app);
		this.settings = Settings.buildSettings(await this.loadSettingsData());
		loggerUtil.init(this);
		this.addSettingTab(new SettingsTab(this.app, this));

		this.destinationPreview = new DestinationPreviewCard(this);
		this.destinationPreview.register();

		this.automaticMoving();

		this.registerEvent(
			this.app.workspace.on("file-open", (file: obsidian.TFile) => {
				if (!this.settings.moveOnOpen) return;
				return this.handleAutoMoveTrigger(file);
			}),
		);

		// "Move on save": Obsidian fires vault "modify" right after the write, before the
		// note is re-indexed, so for a markdown note the cache still holds the tags and
		// frontmatter from *before* this save - a just-added excluded tag was ignored and
		// the note moved anyway. Markdown notes are handled on metadataCache "changed"
		// instead, which fires once the fresh cache is available. Other files have no
		// metadata cache, so "modify" is still the right moment for them.
		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (!this.settings.moveOnSave) return;
				if (!(file instanceof obsidian.TFile) || file.extension === "md") return;
				return this.handleAutoMoveTrigger(file);
			}),
		);

		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				if (!this.settings.moveOnSave) return;
				return this.handleAutoMoveTrigger(file);
			}),
		);

		// A rename can make a file-name rule match. It counts as an edit, so it runs when
		// either per-note trigger is on. The plugin's own moves are renames too; they're
		// skipped, so a move can never trigger another one.
		this.registerEvent(
			this.app.vault.on("rename", (file) => {
				if (!this.settings.moveOnOpen && !this.settings.moveOnSave) return;
				if (!(file instanceof obsidian.TFile)) return;
				if (movingUtil.consumeOwnMove(file.path)) return;
				return this.handleAutoMoveTrigger(file);
			}),
		);

		this.registerEvent(
			this.app.workspace.on("AutoMover:automatic-moving-update", () => {
				loggerUtil.debug("Automatic moving update");
				this.scheduleAutomaticMoving();
			}),
		);

		this.addCommand({
			id: "AutoMover:move-files",
			name: "Move files",
			callback: () => {
				this.goThroughAllFiles();
			},
		});

		this.addRibbonIcon("file-input", "AutoMover: Move files", () => {
			this.goThroughAllFiles();
		});
	}

	/** Sweeps now, then re-arms the timer. Runs on load and on every timer tick. */
	automaticMoving() {
		if (!this.scheduleAutomaticMoving()) return;
		this.goThroughAllFiles({ silentIfUnchanged: true });
	}

	/**
	 * (Re)arms the timer for the next sweep without sweeping now, or stops it when
	 * automatic moving is off. Used when the settings change - the timer field fires a
	 * change on every keystroke, and each one used to trigger a full vault sweep.
	 */
	scheduleAutomaticMoving(): boolean {
		if (!this.settings.automaticMoving || this.settings.timer == null || this.settings.timer <= 0) {
			timerUtil.stopTimer();
			return false;
		}
		timerUtil.startTimer(this.automaticMoving.bind(this), this.settings.timer);
		return true;
	}

	async goThroughAllFiles(options: { silentIfUnchanged?: boolean } = {}) {
		const candidates: obsidian.TFile[] = [];
		for (const file of this.app.vault.getFiles()) {
			if (file == null || file.path == null) continue;
			if (!this.isMetadataReady(file)) continue;
			if (this.isFileExcluded(file)) continue;
			candidates.push(file);
		}

		// Moved one at a time, not via Promise.all: moveFile's duplicate-destination and
		// folder-creation checks are check-then-act, so running them concurrently let two
		// files racing for the same destination path both pass the checks before either
		// write landed - silently overwriting one of them.
		const results: (MoveAttemptResult | null)[] = [];
		for (const file of candidates) {
			results.push(await this.matchAndMoveFile(file));
		}

		const movedByDestination = new Map<string, number>();
		const skipCounts: Partial<Record<MoveOutcome, number>> = {};
		let movedCount = 0;
		for (const result of results) {
			if (result == null || result.outcome === "no_op") continue;
			if (result.outcome === "moved") {
				movedCount++;
				const dest = result.destinationFolder ?? "";
				movedByDestination.set(dest, (movedByDestination.get(dest) ?? 0) + 1);
			} else {
				skipCounts[result.outcome] = (skipCounts[result.outcome] ?? 0) + 1;
			}
		}

		if (options.silentIfUnchanged && movedCount === 0) return;

		const lines: string[] = [];
		if (movedCount === 0) {
			lines.push("No files needed to be moved.");
		} else if (movedByDestination.size === 1) {
			const [dest] = movedByDestination.keys();
			lines.push(`Moved ${movedCount} ${movedCount === 1 ? "file" : "files"} to "${dest}".`);
		} else {
			lines.push(`Moved ${movedCount} ${movedCount === 1 ? "file" : "files"}:`);
			const DEST_LINE_CAP = 8;
			const entries = Array.from(movedByDestination.entries());
			for (const [dest, count] of entries.slice(0, DEST_LINE_CAP)) {
				lines.push(`${count} to "${dest}"`);
			}
			if (entries.length > DEST_LINE_CAP) lines.push(`...and ${entries.length - DEST_LINE_CAP} more destinations`);
		}

		if (this.settings.notifyOnSkip) {
			for (const [outcome, count] of Object.entries(skipCounts) as [MoveOutcome, number][]) {
				const label = OUTCOME_LABELS[outcome];
				if (!label || count === 0) continue;
				lines.push(`${count} ${count === 1 ? "file" : "files"} ${label}.`);
			}
		}

		loggerUtil.infoNotice(lines.join("\n"));
	}

	/** Shared by the "move on open", "move on save" and rename triggers - one match/move attempt for a single file, with a Notice for a successful move (always) or a skip/failure (only when `settings.notifyOnSkip` is on). */
	private async handleAutoMoveTrigger(file: obsidian.TFile | null): Promise<void> {
		if (file == null || file.path == null) return;
		if (!this.isMetadataReady(file)) return;
		if (this.isFileExcluded(file)) return;
		const result = await this.matchAndMoveFile(file);
		if (result == null) return;
		if (result.outcome === "moved") {
			loggerUtil.infoNotice(`Moved "${file.name}" to "${result.destinationFolder}".`);
			return;
		}
		if (!this.settings.notifyOnSkip) return;
		const label = OUTCOME_LABELS[result.outcome];
		if (label) loggerUtil.infoNotice(`"${file.name}" ${label}.`);
	}

	private buildContext(file: obsidian.TFile): NoteContext {
		const cache = this.app.metadataCache.getFileCache(file);
		const tags = cache ? obsidian.getAllTags(cache) : null;
		return {
			fileName: file.name,
			filePath: file.path,
			tags: tags ?? [],
			frontmatter: cache?.frontmatter,
		};
	}

	/**
	 * A markdown note the metadata cache hasn't indexed yet (vault still loading at
	 * startup, or a note that was only just created) has unknown tags/frontmatter, so
	 * tag/frontmatter exclusions can't be checked and it would be routed on its file
	 * name alone. Skip it - the next trigger or sweep picks it up once it's indexed.
	 */
	private isMetadataReady(file: obsidian.TFile): boolean {
		return file.extension !== "md" || this.app.metadataCache.getFileCache(file) != null;
	}

	isFileExcluded(file: obsidian.TFile): boolean {
		if (this.settings.exclusionRules.length === 0) return false;
		return ruleEngineUtil.isExcluded(this.settings.exclusionRules, this.buildContext(file));
	}

	async matchAndMoveFile(file: obsidian.TFile): Promise<MoveAttemptResult | null> {
		const ctx = this.buildContext(file);
		const match = ruleEngineUtil.findMatchingRule(this.settings.rules, ctx);
		if (match == null) return null;

		const resolution = ruleEngineUtil.resolveDestination(match.rule, ctx);
		if (resolution.path === "") return null;

		const outcome = await movingUtil.moveFile(file, resolution.path, {
			fuzzyMatching: this.settings.fuzzyFolderMatching,
			matchStrategy: resolution.matchStrategy ?? this.settings.defaultMatchStrategy,
			autoCreateFolders: resolution.autoCreateFolders ?? this.settings.autoCreateFolders,
			templatePath: resolution.templatePath,
			notifyOnSkip: this.settings.notifyOnSkip,
		});
		// After a fuzzy match the note lands in e.g. "1DL042 - Programmering", not the
		// requested "1dl042" - report where it actually went.
		const destinationFolder = outcome === "moved" ? file.path.slice(0, Math.max(0, file.path.lastIndexOf("/"))) : resolution.path;
		return { outcome, destinationFolder };
	}

	/**
	 * Obsidian's loadData() returns null when data.json is missing (first run), and
	 * undefined when the file can't be parsed. A corrupt file used to be replaced with
	 * the defaults by the next settings change.
	 */
	private async loadSettingsData(): Promise<unknown> {
		let loaded: unknown;
		try {
			loaded = await this.loadData();
		} catch (e) {
			loggerUtil.error("Failed to read data.json", e);
		}
		if (loaded === undefined) {
			this.settingsUnreadable = true;
			loggerUtil.warnNotice(
				"Couldn't read data.json (not valid JSON?). Using the default settings, and changes won't be saved. Fix or delete the file and reload the plugin, or import a settings backup.",
			);
		}
		return loaded;
	}

	async saveSettings(): Promise<void> {
		this.destinationPreview?.refresh();
		if (this.settingsUnreadable) {
			loggerUtil.warn("Settings not saved: data.json couldn't be read at load, so it is left untouched.");
			return;
		}
		await this.saveData(this.settings);
	}

	async onunload() {
		timerUtil.stopTimer();
		this.destinationPreview?.unload();
	}
}
