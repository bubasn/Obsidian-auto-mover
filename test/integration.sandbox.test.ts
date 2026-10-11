/**
 * Integration test that runs the real AutoMoverPlugin logic against real files in a
 * dedicated sandbox folder inside the actual Obsidian-dev vault. vault.getFiles() is
 * narrowed to that folder below, so the user's real notes and attachments are never
 * candidates, even if a file-name rule is added to this test later.
 * The resulting folder tree is left in place afterward so it can be opened and
 * inspected in Obsidian directly.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import AutoMoverPlugin from "main";
import { createTestApp, type FileCache } from "obsidian";
import { Rule } from "Models/Rule";

const VAULT_ROOT = "/home/eliaso/Documents/Coding-Projects/Obsidian-dev";
const SANDBOX = "AutoMover Test Sandbox";
const SANDBOX_ABS = path.join(VAULT_ROOT, SANDBOX);
const COURSES = `${SANDBOX}/60 - Areas/Current Courses`;

function write(relPath: string, content: string): void {
	const abs = path.join(VAULT_ROOT, relPath);
	fs.mkdirSync(path.dirname(abs), { recursive: true });
	fs.writeFileSync(abs, content);
}

function mkdir(relPath: string): void {
	fs.mkdirSync(path.join(VAULT_ROOT, relPath), { recursive: true });
}

function existsInVault(relPath: string): boolean {
	return fs.existsSync(path.join(VAULT_ROOT, relPath));
}

function readInVault(relPath: string): string {
	return fs.readFileSync(path.join(VAULT_ROOT, relPath), "utf8");
}

const fileCaches = new Map<string, FileCache>();
function withTags(relPath: string, tags: string[]): void {
	fileCaches.set(relPath, { tags: tags.map((tag) => ({ tag })) });
}

let plugin: AutoMoverPlugin;

beforeAll(async () => {
	fs.rmSync(SANDBOX_ABS, { recursive: true, force: true });

	// Existing course folder (real-world naming: "{code} - {full name}") - fuzzy match target.
	mkdir(`${COURSES}/1DL042 - Programmering`);
	// Two similarly-prefixed sibling folders - deliberately ambiguous.
	mkdir(`${COURSES}/1DL999 - Course A`);
	mkdir(`${COURSES}/1DL999 - Course B`);
	// A folder-note template for the "brand new course" case.
	write(`${SANDBOX}/Templates/Course Overview.md`, "# <% tp.file.title %>\n\nCourse code: \n");

	write(`${SANDBOX}/Fuzzy match note.md`, "---\ntags: [areas/uu/course/1dl042]\n---\nRoutes into the existing named folder.\n");
	withTags(`${SANDBOX}/Fuzzy match note.md`, ["#areas/uu/course/1dl042"]);

	write(`${SANDBOX}/Ambiguous course note.md`, "---\ntags: [areas/uu/course/1dl999]\n---\nTwo folders match - should be skipped.\n");
	withTags(`${SANDBOX}/Ambiguous course note.md`, ["#areas/uu/course/1dl999"]);

	write(`${SANDBOX}/New course note.md`, "---\ntags: [areas/uu/course/1dl777]\n---\nNo existing folder yet - should create one + a folder note.\n");
	withTags(`${SANDBOX}/New course note.md`, ["#areas/uu/course/1dl777"]);

	write(`${SANDBOX}/AND match note.md`, "---\ntags: [urgent, work]\n---\nHas both tags - AND rule should match.\n");
	withTags(`${SANDBOX}/AND match note.md`, ["#urgent", "#work"]);

	write(`${SANDBOX}/AND non-match note.md`, "---\ntags: [urgent]\n---\nOnly one of the two required tags.\n");
	withTags(`${SANDBOX}/AND non-match note.md`, ["#urgent"]);

	write(`${SANDBOX}/OR match note.md`, "---\ntags: [errand]\n---\nOnly needs one of the OR tags.\n");
	withTags(`${SANDBOX}/OR match note.md`, ["#errand"]);

	write(`${SANDBOX}/Project note.md`, "---\nProject: Website Redesign\n---\nNo sub-rule matches - lands in the project root.\n");
	fileCaches.set(`${SANDBOX}/Project note.md`, { frontmatter: { Project: "Website Redesign" } });

	write(`${SANDBOX}/Meeting notes.md`, "---\nProject: Website Redesign\n---\nMatches the tag sub-rule - lands in the project's Meetings folder.\n");
	fileCaches.set(`${SANDBOX}/Meeting notes.md`, { frontmatter: { Project: "Website Redesign" }, tags: [{ tag: "#meeting" }] });

	const app = createTestApp(VAULT_ROOT, fileCaches);
	const allFiles = app.vault.getFiles.bind(app.vault);
	app.vault.getFiles = () => allFiles().filter((file) => file.path.startsWith(`${SANDBOX}/`));
	plugin = new AutoMoverPlugin(app, { id: "auto-mover", name: "AutoMover Enhanced" });
	plugin.loadData = async () => ({
		schemaVersion: 3,
		moveOnOpen: true,
		exclusionRules: [],
		rules: [
			new Rule(
				{ matchType: "frontmatter", frontmatterField: "Project", pattern: "^Website Redesign$" },
				`${SANDBOX}/Projects/Website Redesign`,
				[new Rule({ matchType: "tag", tags: ["#meeting"] }, "Meetings")],
			),
			new Rule({ matchType: "tag", tags: ["#areas/uu/course/(.+)"] }, `${COURSES}/$1`, [], undefined, `${SANDBOX}/Templates/Course Overview.md`),
			new Rule({ matchType: "tag", tags: ["#urgent", "#work"], matchMode: "all" }, `${SANDBOX}/Priority Inbox`),
			new Rule({ matchType: "tag", tags: ["#quick", "#errand"] }, `${SANDBOX}/Errands`),
		],
		automaticMoving: false,
		timer: null,
		debugLogging: true,
		fuzzyFolderMatching: true,
		defaultMatchStrategy: "startsWith",
		collapseSections: { tutorial: true },
	});

	await plugin.onload();
	await plugin.goThroughAllFiles();
});

afterAll(() => {
	// Left in place intentionally per plan - comment out the next line to inspect
	// in Obsidian, or leave it to keep the vault tidy on repeat runs.
});

describe("AutoMover sandbox integration (real vault files)", () => {
	it("fuzzy-matches the tag capture into the existing named course folder", () => {
		expect(existsInVault(`${COURSES}/1DL042 - Programmering/Fuzzy match note.md`)).toBe(true);
	});

	it("skips the ambiguous course, leaving the note in place", () => {
		expect(existsInVault(`${SANDBOX}/Ambiguous course note.md`)).toBe(true);
		expect(existsInVault(`${COURSES}/1DL999 - Course A/Ambiguous course note.md`)).toBe(false);
		expect(existsInVault(`${COURSES}/1DL999 - Course B/Ambiguous course note.md`)).toBe(false);
	});

	it("creates a brand-new course folder and a folder note from the template", () => {
		expect(existsInVault(`${COURSES}/1dl777/New course note.md`)).toBe(true);
		expect(existsInVault(`${COURSES}/1dl777/1dl777.md`)).toBe(true);
		expect(readInVault(`${COURSES}/1dl777/1dl777.md`)).toContain("Course code:");
	});

	it("AND-mode tag rule only matches when every listed tag is present", () => {
		expect(existsInVault(`${SANDBOX}/Priority Inbox/AND match note.md`)).toBe(true);
		expect(existsInVault(`${SANDBOX}/AND non-match note.md`)).toBe(true);
	});

	it("OR-mode tag rule matches when any listed tag is present", () => {
		expect(existsInVault(`${SANDBOX}/Errands/OR match note.md`)).toBe(true);
	});

	it("a frontmatter rule with no matching sub-rule lands in its own folder", () => {
		expect(existsInVault(`${SANDBOX}/Projects/Website Redesign/Project note.md`)).toBe(true);
	});

	it("a frontmatter rule's tag sub-rule routes into a folder within the parent's destination", () => {
		expect(existsInVault(`${SANDBOX}/Projects/Website Redesign/Meetings/Meeting notes.md`)).toBe(true);
	});
});
