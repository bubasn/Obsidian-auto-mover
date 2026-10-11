import type { Matcher } from "Models/Matcher";
import loggerUtil from "Utils/LoggerUtil";

/** Everything about a note that a Matcher might need to look at. */
export interface NoteContext {
	/** Just the file name (e.g. "Scroll 42.md") - what a "fileName" Rule matches against. */
	fileName: string;
	/** The full vault-relative path - what a "fileName" Exclusion matches against (so a whole folder can be excluded). */
	filePath: string;
	/** Tags including the leading "#". */
	tags: string[];
	frontmatter?: Record<string, unknown>;
}

export interface MatchOptions {
	/** "fileName" matchers test against this field of the context. Rules use "name" (the note's title); exclusions use "path" (so a folder-style pattern excludes everything under it). */
	fileNameSource: "name" | "path";
}

const DEFAULT_OPTIONS: MatchOptions = { fileNameSource: "name" };

class MatcherUtil {
	private static instance: MatcherUtil;
	private regexCache: Map<string, RegExp> = new Map();
	private reportedInvalid: Set<string> = new Set();

	private constructor() {}

	public static getInstance(): MatcherUtil {
		if (!MatcherUtil.instance) {
			MatcherUtil.instance = new MatcherUtil();
		}
		return MatcherUtil.instance;
	}

	/** Tag patterns are compiled with the "i" flag: Obsidian treats `#Important` and `#important` as the same tag. */
	private getCompiledRegex(pattern: string, flags = ""): RegExp {
		const key = `${flags}/${pattern}`;
		if (!this.regexCache.has(key)) {
			this.regexCache.set(key, new RegExp(pattern, flags));
		}
		return this.regexCache.get(key)!;
	}

	/** Logs each invalid pattern once - it's re-checked for every note on every trigger and sweep. */
	public isValidRegex(pattern: string): boolean {
		try {
			new RegExp(pattern);
			return true;
		} catch (e) {
			if (e instanceof SyntaxError && !this.reportedInvalid.has(pattern)) {
				this.reportedInvalid.add(pattern);
				loggerUtil.error(`Invalid regex pattern: ${e.message}`);
			}
			return false;
		}
	}

	/** The field's value, falling back to a differently-cased key ("project" for "Project") - Obsidian treats property names case-insensitively, and the original AutoMover read both. */
	private frontmatterValueStrings(ctx: NoteContext, field: string): string[] {
		const frontmatter = ctx.frontmatter ?? {};
		let value = frontmatter[field];
		if (value == null) {
			const key = Object.keys(frontmatter).find((k) => k.toLowerCase() === field.toLowerCase());
			if (key != null) value = frontmatter[key];
		}
		// Only plain values are matched: an object (nested YAML) would read as "[object Object]".
		const values = Array.isArray(value) ? value : [value];
		return values.filter((v) => v != null && typeof v !== "object").map((v) => String(v));
	}

	/** Does `matcher` match this note at all? */
	public matches(matcher: Matcher, ctx: NoteContext, options: MatchOptions = DEFAULT_OPTIONS): boolean {
		switch (matcher.matchType) {
			case "fileName": {
				if (matcher.pattern === "" || !this.isValidRegex(matcher.pattern)) return false;
				const source = options.fileNameSource === "path" ? ctx.filePath : ctx.fileName;
				return this.getCompiledRegex(matcher.pattern).test(source);
			}
			case "tag": {
				const patterns = matcher.tags.filter((p) => p !== "");
				if (patterns.length === 0) return false;
				const invalid = patterns.find((p) => !this.isValidRegex(p));
				if (invalid != null) return false;
				const patternMatches = (pattern: string) => {
					const regex = this.getCompiledRegex(pattern, "i");
					return ctx.tags.some((tag) => regex.test(tag));
				};
				return matcher.matchMode === "all" ? patterns.every(patternMatches) : patterns.some(patternMatches);
			}
			case "frontmatter": {
				if (matcher.frontmatterField === "" || matcher.pattern === "" || !this.isValidRegex(matcher.pattern)) return false;
				const regex = this.getCompiledRegex(matcher.pattern);
				return this.frontmatterValueStrings(ctx, matcher.frontmatterField).some((value) => regex.test(value));
			}
		}
	}

	/** The capture groups from whichever source string actually matched - used to substitute $1, $2, ... into a destination folder. */
	public getGroupMatches(matcher: Matcher, ctx: NoteContext, options: MatchOptions = DEFAULT_OPTIONS): RegExpMatchArray | null {
		switch (matcher.matchType) {
			case "fileName": {
				if (matcher.pattern === "" || !this.isValidRegex(matcher.pattern)) return null;
				const source = options.fileNameSource === "path" ? ctx.filePath : ctx.fileName;
				return source.match(this.getCompiledRegex(matcher.pattern));
			}
			case "tag": {
				// tags[0] is tried first (it's the "primary" pattern), but an OR rule can
				// match through any of its patterns - so fall through to the others rather
				// than returning null and leaving a literal "$1" in the destination.
				for (const pattern of matcher.tags) {
					if (pattern === "" || !this.isValidRegex(pattern)) continue;
					const regex = this.getCompiledRegex(pattern, "i");
					for (const tag of ctx.tags) {
						const m = tag.match(regex);
						if (m) return m;
					}
				}
				return null;
			}
			case "frontmatter": {
				if (matcher.frontmatterField === "" || matcher.pattern === "" || !this.isValidRegex(matcher.pattern)) return null;
				const regex = this.getCompiledRegex(matcher.pattern);
				for (const value of this.frontmatterValueStrings(ctx, matcher.frontmatterField)) {
					const m = value.match(regex);
					if (m) return m;
				}
				return null;
			}
		}
	}

	public isTemplateGrouped(template: string): boolean {
		return /\$\d/.test(template);
	}

	/**
	 * Substitutes $1, $2, ... in `template` using the actual capture groups the regex
	 * engine found (matches[0] is the full match, matches[1..n] are the groups). Goes
	 * from the highest group number down to 1 and replaces every occurrence (not just
	 * the first) - highest-first so "$10" is consumed whole instead of "$1" inside it
	 * matching first and corrupting it, and "replace every occurrence" so a template
	 * that reuses the same group twice (e.g. "Scrolls/$1/$1-copy") substitutes both.
	 */
	public substituteGroups(template: string, matches: RegExpMatchArray): string {
		let result = template;
		for (let i = matches.length - 1; i >= 1; i--) {
			result = result.split(`$${i}`).join(matches[i] ?? "");
		}
		return result;
	}
}

const matcherUtil = MatcherUtil.getInstance();
export default matcherUtil;
