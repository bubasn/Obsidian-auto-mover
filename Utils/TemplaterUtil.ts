import loggerUtil from "Utils/LoggerUtil";
import { TFile, TFolder, type App } from "obsidian";

/**
 * Shape of Templater's own public API, as exposed on its plugin instance
 * (`app.plugins.plugins["templater-obsidian"].templater`). Confirmed by inspecting
 * Templater 2.25.0's bundled main.js: `create_new_note_from_template(t, r, i, n=true)`
 * where `t` is the template TFile, `r` is a destination TFolder (or path string),
 * `i` is the new note's filename *without* extension, and `n` controls whether the
 * new note is opened in the workspace afterward.
 */
interface TemplaterApi {
	create_new_note_from_template(
		template: TFile,
		folder?: TFolder | string,
		filename?: string,
		openNewNote?: boolean,
	): Promise<TFile | undefined>;
}

interface TemplaterPlugin {
	templater?: TemplaterApi;
}

/**
 * Creates the optional "folder note" (a note named identically to a newly-created
 * folder, placed inside it) that a rule's `templatePath` requests. Prefers Templater's
 * own API - so a template's `<% ... %>` commands are processed for real - and falls
 * back to a plain copy of the template's raw text if Templater isn't installed.
 */
class TemplaterUtil {
	private static instance: TemplaterUtil;
	private app!: App;
	/** The "Templater isn't installed" notice is shown once per session (plugin load), not once per folder note. */
	private warnedNoTemplater = false;

	private constructor() {}

	public static getInstance(): TemplaterUtil {
		if (!TemplaterUtil.instance) {
			TemplaterUtil.instance = new TemplaterUtil();
		}
		return TemplaterUtil.instance;
	}

	public init(app: App): void {
		this.app = app;
		this.warnedNoTemplater = false;
	}

	private getTemplaterPlugin(): TemplaterPlugin | null {
		const plugins = (this.app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins;
		const plugin = plugins?.plugins?.["templater-obsidian"] as TemplaterPlugin | undefined;
		return plugin?.templater ? plugin : null;
	}

	public isTemplaterAvailable(): boolean {
		return this.getTemplaterPlugin() != null;
	}

	public async createFolderNote(folderPath: string, templatePath: string): Promise<boolean> {
		const folderName = folderPath.split("/").filter(Boolean).pop() ?? folderPath;
		const notePath = `${folderPath}/${folderName}.md`;

		if (this.app.vault.getAbstractFileByPath(notePath)) {
			loggerUtil.debug(`Folder note already exists at "${notePath}", skipping template creation`);
			return false;
		}

		const templateFile = this.app.vault.getAbstractFileByPath(templatePath);
		if (!(templateFile instanceof TFile)) {
			loggerUtil.warnNotice(`Template not found at "${templatePath}" - folder note skipped.`);
			return false;
		}

		const templaterPlugin = this.getTemplaterPlugin();
		if (templaterPlugin?.templater) {
			try {
				const folder = this.app.vault.getAbstractFileByPath(folderPath);
				const created = await templaterPlugin.templater.create_new_note_from_template(
					templateFile,
					folder instanceof TFolder ? folder : folderPath,
					folderName,
					false,
				);
				// Templater reports its own errors (e.g. a template syntax error) and then
				// returns nothing instead of throwing.
				if (created == null) {
					loggerUtil.warn(`Templater didn't create folder note "${notePath}" from template "${templatePath}"`);
					return false;
				}
				loggerUtil.debug(`Created folder note "${notePath}" from template "${templatePath}" via Templater`);
				return true;
			} catch (e) {
				loggerUtil.errorNotice(`Templater failed to create folder note "${notePath}"`, e);
				return false;
			}
		}

		try {
			const content = await this.app.vault.read(templateFile);
			await this.app.vault.create(notePath, content);
			if (this.warnedNoTemplater) {
				loggerUtil.warn(`Templater isn't installed - folder note "${notePath}" created without processing template commands.`);
			} else {
				this.warnedNoTemplater = true;
				loggerUtil.warnNotice("Templater isn't installed - folder notes are created without processing template commands.");
			}
			return true;
		} catch (e) {
			loggerUtil.errorNotice(`Failed to create folder note "${notePath}"`, e);
			return false;
		}
	}
}

const templaterUtil = TemplaterUtil.getInstance();
export default templaterUtil;
