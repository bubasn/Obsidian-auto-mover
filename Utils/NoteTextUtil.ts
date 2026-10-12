import type { NoteContext } from "Utils/MatcherUtil";

/**
 * Reads a note's tags and frontmatter straight from its text, for the live destination
 * preview. The metadata cache is only updated once Obsidian saves the note (a second or
 * two after you stop typing), so a preview built from it would lag behind the tag you
 * just typed. This follows Obsidian's own tag rules closely enough for routing: a tag is
 * "#" plus letters, digits, "_", "-" or "/", at the start of a line or after whitespace,
 * with at least one character that isn't a digit. Code blocks, inline code and comments
 * are skipped.
 */

/** Splits off a leading "---" frontmatter block. Returns null for `yaml` when the note has none. */
export function splitFrontmatter(text: string): { yaml: string | null; body: string } {
	const match = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
	// An empty block ("---\n---") is valid frontmatter too.
	const empty = /^---\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
	if (match) return { yaml: match[1], body: text.slice(match[0].length) };
	if (empty) return { yaml: "", body: text.slice(empty[0].length) };
	return { yaml: null, body: text };
}

/** Removes the parts of a note body where a "#word" is not a tag. */
function stripNonTagText(body: string): string {
	return body
		.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, "")
		.replace(/`[^`\n]*`/g, "")
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/%%[\s\S]*?%%/g, "");
}

const INLINE_TAG = /(?:^|\s)#([\p{L}\p{N}_\-/]+)/gu;

export function extractInlineTags(body: string): string[] {
	const tags: string[] = [];
	for (const match of stripNonTagText(body).matchAll(INLINE_TAG)) {
		const tag = match[1].replace(/\/+$/, "");
		if (tag === "" || /^\d+$/.test(tag)) continue;
		tags.push(`#${tag}`);
	}
	return tags;
}

/** `tags:` / `tag:` in frontmatter, as a list or a comma/space-separated string. */
export function extractFrontmatterTags(frontmatter: Record<string, unknown> | null | undefined): string[] {
	if (frontmatter == null) return [];
	const raw = frontmatter.tags ?? frontmatter.tag;
	const values = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,\s]+/) : [];
	return values
		.filter((v): v is string | number => typeof v === "string" || typeof v === "number")
		.map((v) => String(v).trim().replace(/^#/, ""))
		.filter((v) => v !== "")
		.map((v) => `#${v}`);
}

/**
 * Builds the context the rules are matched against from the note's current text.
 * `parseYaml` is Obsidian's parser (passed in so this stays testable). When the
 * frontmatter can't be parsed yet - you're halfway through typing it - `fallbackFrontmatter`
 * (the last version the metadata cache read) is used instead.
 */
export function contextFromNoteText(
	file: { name: string; path: string },
	text: string,
	parseYaml: (yaml: string) => unknown,
	fallbackFrontmatter?: Record<string, unknown>,
): NoteContext {
	const { yaml, body } = splitFrontmatter(text);
	let frontmatter: Record<string, unknown> | undefined;
	if (yaml != null) {
		try {
			const parsed = yaml.trim() === "" ? {} : parseYaml(yaml);
			frontmatter = parsed != null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
		} catch {
			frontmatter = fallbackFrontmatter;
		}
	}
	const tags = Array.from(new Set([...extractFrontmatterTags(frontmatter), ...extractInlineTags(body)]));
	return { fileName: file.name, filePath: file.path, tags, frontmatter };
}
