import { describe, expect, it } from "vitest";
import { CURRENT_SCHEMA_VERSION, migrateSettings } from "Settings/Migrations";

describe("migrateSettings", () => {
	it("migrates project rules first, then moving rules, then tag rules, preserving old precedence", () => {
		const old = {
			projectRules: [{ projectName: "Website Redesign", folder: "Projects/Website Redesign", rules: [{ regex: "Meeting", folder: "Meetings" }] }],
			movingRules: [{ regex: "Scroll (\\d+)", folder: "Scrolls/$1" }],
			tagRules: [{ tags: ["#urgent", "#work"], matchMode: "all", folder: "Priority Inbox" }],
		};
		const migrated = migrateSettings(old);

		expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
		expect(migrated.movingRules).toBeUndefined();
		expect(migrated.tagRules).toBeUndefined();
		expect(migrated.projectRules).toBeUndefined();

		expect(migrated.rules).toHaveLength(3);
		const [project, moving, tag] = migrated.rules;

		expect(project.matchType).toBe("frontmatter");
		expect(project.frontmatterField).toBe("Project");
		expect(project.pattern).toBe("^Website Redesign$");
		expect(project.folder).toBe("Projects/Website Redesign");
		expect(project.subRules).toHaveLength(1);
		expect(project.subRules[0].matchType).toBe("fileName");
		expect(project.subRules[0].pattern).toBe("Meeting");
		expect(project.subRules[0].folder).toBe("Meetings");

		expect(moving.matchType).toBe("fileName");
		expect(moving.pattern).toBe("Scroll (\\d+)");
		expect(moving.folder).toBe("Scrolls/$1");

		expect(tag.matchType).toBe("tag");
		expect(tag.tags).toEqual(["#urgent", "#work"]);
		expect(tag.matchMode).toBe("all");
		expect(tag.folder).toBe("Priority Inbox");
	});

	it("escapes regex-special characters in a migrated project name", () => {
		const migrated = migrateSettings({ projectRules: [{ projectName: "C++ (v2)", folder: "Projects/Cpp" }] });
		expect(migrated.rules[0].pattern).toBe("^C\\+\\+ \\(v2\\)$");
	});

	it("still coerces old-shape {regex, folder} tag rules even when schemaVersion already claims 2", () => {
		// Reproduces a real data.json found in the wild: stamped schemaVersion 2, but
		// containing tag rules that were never actually run through the v1->v2
		// coercion (old {regex, folder} shape instead of {tags, matchMode, folder}).
		const stale = {
			schemaVersion: 2,
			tagRules: [{ regex: "#areas/uu/course/(.+)", folder: "Areas/$1" }],
		};
		const migrated = migrateSettings(stale);
		expect(migrated.rules).toHaveLength(1);
		expect(migrated.rules[0].matchType).toBe("tag");
		expect(migrated.rules[0].tags).toEqual(["#areas/uu/course/(.+)"]);
		expect(migrated.rules[0].matchMode).toBe("any");
		expect(migrated.rules[0].folder).toBe("Areas/$1");
	});

	it("migrates old flat exclusion rules to the Matcher shape, still keyed on the file path", () => {
		const migrated = migrateSettings({ exclusionRules: [{ regex: "^Templates/" }] });
		expect(migrated.exclusionRules).toHaveLength(1);
		expect(migrated.exclusionRules[0].matchType).toBe("fileName");
		expect(migrated.exclusionRules[0].pattern).toBe("^Templates/");
	});

	it("is idempotent on already-migrated (v3) settings and does not touch explicit values", () => {
		const current = {
			schemaVersion: CURRENT_SCHEMA_VERSION,
			rules: [{ matchType: "tag", pattern: "", tags: ["#a", "#b"], matchMode: "all", frontmatterField: "", folder: "X", subRules: [] }],
			exclusionRules: [{ matchType: "fileName", pattern: "^Archive/", tags: [""], matchMode: "any", frontmatterField: "" }],
			fuzzyFolderMatching: false,
			defaultMatchStrategy: "contains",
		};
		const migrated = migrateSettings(current);
		expect(migrated.rules).toEqual(current.rules);
		expect(migrated.exclusionRules).toEqual(current.exclusionRules);
		expect(migrated.fuzzyFolderMatching).toBe(false);
		expect(migrated.defaultMatchStrategy).toBe("contains");
	});

	it("handles a settings object with none of the old or new rule arrays", () => {
		const migrated = migrateSettings({});
		expect(migrated.rules).toEqual([]);
		expect(migrated.exclusionRules).toEqual([]);
		expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
	});
});

describe("buildSettings (plugin load path)", () => {
	it("migrates unversioned original-AutoMover data instead of treating it as current", async () => {
		const { buildSettings, DEFAULT_SETTINGS } = await import("Settings/Settings");
		const settings = buildSettings({
			moveOnOpen: true,
			movingRules: [{ regex: "Invoice", folder: "Finance" }],
			tagRules: [{ regex: "#urgent", folder: "Inbox" }],
			exclusionRules: [{ regex: "^Templates/" }],
			automaticMoving: false,
			timer: null,
		});
		expect(settings.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
		expect(settings.rules).toHaveLength(2);
		expect(settings.rules[0].pattern).toBe("Invoice");
		expect(settings.rules[1].tags).toEqual(["#urgent"]);
		expect(settings.exclusionRules[0].matchType).toBe("fileName");
		expect(settings.exclusionRules[0].pattern).toBe("^Templates/");
		expect(DEFAULT_SETTINGS.rules).toEqual([]);
	});

	it("fills defaults on a fresh install without sharing the default arrays", async () => {
		const { buildSettings, DEFAULT_SETTINGS } = await import("Settings/Settings");
		const settings = buildSettings(null);
		expect(settings.rules).toEqual([]);
		expect(settings.fuzzyFolderMatching).toBe(true);
		expect(settings.moveOnOpen).toBe(true);
		expect(settings.rules).not.toBe(DEFAULT_SETTINGS.rules);
	});
});

describe("migrateSettings - simple-builder patterns from older versions", () => {
	it("rebuilds a builder-generated file-name pattern so it no longer captures the extension", () => {
		const migrated = migrateSettings({
			schemaVersion: 3,
			rules: [
				{ matchType: "fileName", pattern: "^Scroll (.*)$", patternBuilder: { mode: "startsWith", base: "Scroll " }, folder: "Scrolls/$1", subRules: [] },
				{ matchType: "fileName", pattern: "^Scroll (.*)$", folder: "Raw/$1", subRules: [] },
			],
		});
		expect("Scroll 42.md".match(new RegExp(migrated.rules[0].pattern))?.[1]).toBe("42");
		expect(migrated.rules[1].pattern).toBe("^Scroll (.*)$");
	});

	it("leaves a pattern alone when it no longer equals what the builder generated", () => {
		const migrated = migrateSettings({
			schemaVersion: 3,
			rules: [{ matchType: "fileName", pattern: "^Edited$", patternBuilder: { mode: "startsWith", base: "Scroll " }, folder: "X", subRules: [] }],
		});
		expect(migrated.rules[0].pattern).toBe("^Edited$");
	});

	it("rebuilds an exclusion's exact folder pattern so it covers the folder's contents", () => {
		const migrated = migrateSettings({
			schemaVersion: 3,
			exclusionRules: [{ matchType: "fileName", pattern: "^Archive$", patternBuilder: { mode: "exact", base: "Archive" } }],
		});
		expect(new RegExp(migrated.exclusionRules[0].pattern).test("Archive/x.md")).toBe(true);
	});

	it("rebuilds a tag builder pattern whose base was typed without '#'", () => {
		const migrated = migrateSettings({
			schemaVersion: 3,
			rules: [{ matchType: "tag", tags: ["^meeting$"], tagBuilders: [{ mode: "exact", base: "meeting" }], folder: "M", subRules: [] }],
		});
		expect(migrated.rules[0].tags).toEqual(["^#meeting$"]);
	});

	it("rebuilds a builder 'Contains' pattern so it no longer matches the extension (OPEN-11)", () => {
		const migrated = migrateSettings({
			schemaVersion: 3,
			rules: [{ matchType: "fileName", pattern: "md", patternBuilder: { mode: "contains", base: "md" }, folder: "X", subRules: [] }],
		});
		expect(new RegExp(migrated.rules[0].pattern).test("Invoice.md")).toBe(false);
		expect(new RegExp(migrated.rules[0].pattern).test("md notes.md")).toBe(true);
	});
});

