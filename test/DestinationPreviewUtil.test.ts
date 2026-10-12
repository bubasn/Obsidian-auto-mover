import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, TFolder } from "obsidian";
import { Rule } from "Models/Rule";
import { ExclusionRule } from "Models/ExclusionRule";
import { buildSettings, type AutoMoverSettings } from "Settings/Settings";
import { buildDestinationPreview, collapseSegments, describeRuleChain, describeWhen } from "Utils/DestinationPreviewUtil";
import type { NoteContext } from "Utils/MatcherUtil";
import movingUtil from "Utils/MovingUtil";
import { makeTempVault, mkdirp, writeFile } from "./testUtils";

let vault: ReturnType<typeof makeTempVault>;
let app: ReturnType<typeof createTestApp>;

beforeEach(() => {
	vault = makeTempVault();
	app = createTestApp(vault.dir);
	movingUtil.init(app as never);
});

afterEach(() => vault.cleanup());

const deps = () => ({
	folderExists: (path: string) => app.vault.getAbstractFileByPath(path) instanceof TFolder,
	hasNameClash: (folder: string, name: string) => movingUtil.hasNameClash(folder, name),
});

/** The course setup from the README: #course/<code> → Courses/<code>, with an #important sub-rule. */
function courseRule(): Rule {
	const important = new Rule({ matchType: "tag", tags: ["^#important$"] }, "important");
	important.name = "Important";
	const rule = new Rule({ matchType: "tag", tags: ["^#course/([^/]+)"] }, "Courses/$1", [important]);
	rule.name = "Courses";
	return rule;
}

function settings(overrides: Partial<AutoMoverSettings> = {}): AutoMoverSettings {
	return buildSettings({ schemaVersion: 3, rules: [courseRule()], ...overrides });
}

const note = (tags: string[], fileName = "Lecture.md"): NoteContext => ({ fileName, filePath: `Inbox/${fileName}`, tags, frontmatter: {} });

describe("buildDestinationPreview", () => {
	it("is null when no rule matches, so the card stays hidden", () => {
		expect(buildDestinationPreview(note(["#random"]), "Inbox", settings(), deps())).toBeNull();
	});

	it("is green when the folder exists", () => {
		mkdirp(vault.dir, "Courses/1DL042");
		const preview = buildDestinationPreview(note(["#course/1DL042"]), "Inbox", settings(), deps());
		expect(preview).toMatchObject({
			tone: "ok",
			headline: "Will move to",
			path: "Courses/1DL042",
			segments: [
				{ name: "Courses", isNew: false },
				{ name: "1DL042", isNew: false },
			],
			detail: "This folder exists.",
			ruleLabel: 'Rule 1 "Courses"',
			when: "Moves the next time you open the note.",
			inPlace: false,
		});
	});

	it("follows a dynamic folder into an existing similar folder (fuzzy)", () => {
		mkdirp(vault.dir, "Courses/1DL042 - Programmering");
		const preview = buildDestinationPreview(note(["#course/1dl042"]), "Inbox", settings(), deps());
		expect(preview?.tone).toBe("ok");
		expect(preview?.path).toBe("Courses/1DL042 - Programmering");
		expect(preview?.detail).toContain('closest match for "Courses/1dl042"');
	});

	it("is orange and marks the new folders when they will be created", () => {
		mkdirp(vault.dir, "Courses");
		const preview = buildDestinationPreview(note(["#course/1DL999", "#important"]), "Inbox", settings(), deps());
		expect(preview).toMatchObject({
			tone: "create",
			path: "Courses/1DL999/important",
			segments: [
				{ name: "Courses", isNew: false },
				{ name: "1DL999", isNew: true },
				{ name: "important", isNew: true },
			],
			ruleLabel: 'Rule 1 "Courses" › "Important"',
		});
		expect(preview?.detail).toContain("will be created");
	});

	it("is red when the folder is missing and creating folders is off", () => {
		const preview = buildDestinationPreview(note(["#course/1DL999"]), "Inbox", settings({ autoCreateFolders: false }), deps());
		expect(preview).toMatchObject({ tone: "blocked", headline: "Won't move", path: "Courses/1DL999", when: "" });
		expect(preview?.detail).toContain("creating folders is off");
	});

	it("respects a rule's own create-folders override", () => {
		const rule = courseRule();
		rule.autoCreateFolders = true;
		const preview = buildDestinationPreview(note(["#course/1DL999"]), "Inbox", settings({ rules: [rule], autoCreateFolders: false }), deps());
		expect(preview?.tone).toBe("create");
	});

	it("is red with the candidates when the fuzzy match is ambiguous", () => {
		mkdirp(vault.dir, "Courses/1DL042 - Programmering");
		mkdirp(vault.dir, "Courses/1DL042 - Old");
		const preview = buildDestinationPreview(note(["#course/1DL042"]), "Inbox", settings(), deps());
		expect(preview).toMatchObject({ tone: "blocked", segments: [], path: "" });
		expect(preview?.detail).toMatch(/^Several folders match: "1DL042 - (Programmering|Old)", "1DL042 - (Programmering|Old)"\. Rename one/);
	});

	it("isn't ambiguous for a note already in one of the candidates, like a real move", () => {
		mkdirp(vault.dir, "Courses/1DL042 - Programmering");
		mkdirp(vault.dir, "Courses/1DL042 - Old");
		const preview = buildDestinationPreview(note(["#course/1DL042"]), "Courses/1DL042 - Old", settings(), deps());
		expect(preview).toMatchObject({ tone: "ok", headline: "Already in its folder", path: "Courses/1DL042 - Old", inPlace: true });
	});

	it("is red when a file with the same name is already there", () => {
		mkdirp(vault.dir, "Courses/1DL042");
		writeFile(vault.dir, "Courses/1DL042/lecture.md");
		const preview = buildDestinationPreview(note(["#course/1DL042"]), "Inbox", settings(), deps());
		expect(preview?.tone).toBe("blocked");
		expect(preview?.detail).toContain('"Lecture.md" is already in this folder');
	});

	it("is red when the folder can't be used", () => {
		const rule = new Rule({ matchType: "tag", tags: ["^#course$"] }, "Courses/$2");
		const preview = buildDestinationPreview(note(["#course"]), "Inbox", settings({ rules: [rule] }), deps());
		expect(preview).toMatchObject({ tone: "blocked", segments: [], path: "" });
	});

	it("says when an exclusion keeps a matching note in place", () => {
		const exclusion = new ExclusionRule({ matchType: "tag", tags: ["^#keep$"] });
		exclusion.name = "Pinned";
		const preview = buildDestinationPreview(note(["#course/1DL042", "#keep"]), "Inbox", settings({ exclusionRules: [exclusion] }), deps());
		expect(preview).toMatchObject({ tone: "excluded", headline: "Won't move", ruleLabel: 'Rule 1 "Courses"' });
		expect(preview?.detail).toBe('Excluded by exclusion 1 "Pinned", so it stays where it is.');
	});

	it("stays hidden for an excluded note no rule would move", () => {
		const exclusion = new ExclusionRule({ matchType: "tag", tags: ["^#keep$"] });
		expect(buildDestinationPreview(note(["#keep"]), "Inbox", settings({ exclusionRules: [exclusion] }), deps())).toBeNull();
	});
});

describe("collapseSegments", () => {
	const seg = (name: string, isNew = false) => ({ name, isNew });

	it("leaves a short path alone", () => {
		const path = [seg("Courses"), seg("1DL042")];
		expect(collapseSegments(path)).toEqual(path);
	});

	it("keeps the first and last folders of a deep path", () => {
		const path = ["Plugin Tests", "AutoMover Enhanced", "Sandbox 2", "Courses", "C100"].map((n) => seg(n));
		expect(collapseSegments(path)).toEqual([seg("Plugin Tests"), { collapsed: ["AutoMover Enhanced"] }, seg("Sandbox 2"), seg("Courses"), seg("C100")]);
	});

	it("never hides a folder that will be created", () => {
		const path = [seg("A"), seg("B"), seg("C", true), seg("D", true), seg("E", true), seg("F", true)];
		expect(collapseSegments(path)).toEqual([seg("A"), { collapsed: ["B"] }, ...path.slice(2)]);
	});
});

describe("labels", () => {
	it("numbers unnamed sub-rules", () => {
		const sub = new Rule({ matchType: "tag", tags: ["^#a$"] }, "a");
		const top = new Rule({ matchType: "tag", tags: ["^#b$"] }, "b", [new Rule(), sub]);
		expect(describeRuleChain([top, sub], 2)).toBe("Rule 3 › sub-rule 2");
	});

	it("names the trigger that moves the note first", () => {
		const off = { moveOnOpen: false, moveOnSave: false, automaticMoving: false, timer: null };
		expect(describeWhen({ ...off, moveOnSave: true, moveOnOpen: true })).toBe("Moves when the note is saved.");
		expect(describeWhen({ ...off, automaticMoving: true, timer: 60000 })).toBe("Moves on the next timer run.");
		expect(describeWhen(off)).toBe('Moves when you run "Move files".');
	});
});
