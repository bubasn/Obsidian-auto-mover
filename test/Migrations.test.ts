import { describe, expect, it } from "vitest";
import { CURRENT_SCHEMA_VERSION, migrateSettings } from "Settings/Migrations";

describe("migrateSettings", () => {
	it("converts old single-tag {regex, folder} rules into TagRule shape", () => {
		const old = {
			tagRules: [{ regex: "#areas/uu/course/(.+)", folder: "Courses/$1" }],
		};
		const migrated = migrateSettings(old);

		expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
		expect(migrated.tagRules[0].tags).toEqual(["#areas/uu/course/(.+)"]);
		expect(migrated.tagRules[0].matchMode).toBe("any");
		expect(migrated.tagRules[0].folder).toBe("Courses/$1");
		expect(migrated.fuzzyFolderMatching).toBe(true);
		expect(migrated.defaultMatchStrategy).toBe("startsWith");
	});

	it("preserves multiple old tag rules, migrating each independently", () => {
		const old = {
			tagRules: [
				{ regex: "#areas/uu/course/(.+)", folder: "Areas/$1" },
				{ regex: "#projects/uu/course/(.+)", folder: "Projects/$1" },
			],
		};
		const migrated = migrateSettings(old);
		expect(migrated.tagRules).toHaveLength(2);
		expect(migrated.tagRules[1].tags).toEqual(["#projects/uu/course/(.+)"]);
		expect(migrated.tagRules[1].folder).toBe("Projects/$1");
	});

	it("is idempotent on already-migrated settings and does not touch explicit values", () => {
		const current = {
			schemaVersion: CURRENT_SCHEMA_VERSION,
			tagRules: [{ tags: ["#a", "#b"], matchMode: "all", folder: "X" }],
			fuzzyFolderMatching: false,
			defaultMatchStrategy: "contains",
		};
		const migrated = migrateSettings(current);
		expect(migrated.tagRules).toEqual(current.tagRules);
		expect(migrated.fuzzyFolderMatching).toBe(false);
		expect(migrated.defaultMatchStrategy).toBe("contains");
	});

	it("handles a settings object with no tagRules at all", () => {
		const migrated = migrateSettings({});
		expect(migrated.tagRules).toEqual([]);
		expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
	});

	it("still coerces old-shape {regex, folder} tag rules even when schemaVersion already claims 2", () => {
		// Reproduces a real data.json found in the wild: stamped schemaVersion 2, but
		// containing rules that were never actually run through the v1->v2 coercion.
		// Without the fix, these silently match nothing (RuleMatcherUtil finds no
		// `tags` array and skips them) despite the settings UI showing them as "set".
		const stale = {
			schemaVersion: 2,
			tagRules: [{ regex: "#areas/uu/course/(.+)", folder: "Areas/$1" }],
		};
		const migrated = migrateSettings(stale);
		expect(migrated.tagRules[0].tags).toEqual(["#areas/uu/course/(.+)"]);
		expect(migrated.tagRules[0].matchMode).toBe("any");
		expect(migrated.tagRules[0].folder).toBe("Areas/$1");
	});
});
