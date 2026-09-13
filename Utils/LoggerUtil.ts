import type AutoMoverPlugin from "main";
import { Notice } from "obsidian";

class LoggerUtil {
	private static instance: LoggerUtil;
	private static readonly PREFIX = "[AutoMover]";
	/** Shown on every Notice toast so it's identifiable among other plugins' toasts - callers should NOT bake their own "AutoMover:" into a message. */
	private static readonly NOTICE_PREFIX = "AutoMover: ";
	private static readonly NOTICE_DURATION_MS = 5000;
	private plugin: AutoMoverPlugin | null = null;

	private constructor() {}

	public static getInstance(): LoggerUtil {
		if (!LoggerUtil.instance) {
			LoggerUtil.instance = new LoggerUtil();
		}
		return LoggerUtil.instance;
	}

	public init(plugin: AutoMoverPlugin): void {
		this.plugin = plugin;
	}

	private isDebugEnabled(): boolean {
		return this.plugin?.settings?.debugLogging === true;
	}

	public debug(...args: unknown[]): void {
		if (!this.isDebugEnabled()) return;
		console.debug(LoggerUtil.PREFIX, ...args);
	}

	public info(...args: unknown[]): void {
		console.info(LoggerUtil.PREFIX, ...args);
	}

	public warn(...args: unknown[]): void {
		console.warn(LoggerUtil.PREFIX, ...args);
	}

	public error(...args: unknown[]): void {
		console.error(LoggerUtil.PREFIX, ...args);
	}

	public infoNotice(message: string, ...extra: unknown[]): void {
		console.info(LoggerUtil.PREFIX, message, ...extra);
		new Notice(LoggerUtil.NOTICE_PREFIX + message, LoggerUtil.NOTICE_DURATION_MS);
	}

	public warnNotice(message: string, ...extra: unknown[]): void {
		console.warn(LoggerUtil.PREFIX, message, ...extra);
		new Notice(LoggerUtil.NOTICE_PREFIX + message, LoggerUtil.NOTICE_DURATION_MS);
	}

	public errorNotice(message: string, ...extra: unknown[]): void {
		console.error(LoggerUtil.PREFIX, message, ...extra);
		new Notice(LoggerUtil.NOTICE_PREFIX + message, LoggerUtil.NOTICE_DURATION_MS);
	}
}

const loggerUtil = LoggerUtil.getInstance();
export default loggerUtil;
