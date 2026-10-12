// @vitest-environment happy-dom
/**
 * Renders the destination preview card into a stand-in note view and checks it follows
 * what is typed: shown once a rule matches, coloured by outcome, hidden again by the
 * close button until the destination changes, and gone when the setting is off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AutoMoverPlugin from "main";
import { createTestApp, installDomHelpers, MarkdownView, TFile } from "obsidian";
import { Rule } from "Models/Rule";
import { buildSettings } from "Settings/Settings";
import { DestinationPreviewCard } from "UI/DestinationPreviewCard";
import movingUtil from "Utils/MovingUtil";
import { makeTempVault, mkdirp } from "./testUtils";

installDomHelpers();

let vault: ReturnType<typeof makeTempVault>;
let plugin: AutoMoverPlugin;
let view: MarkdownView;
let card: DestinationPreviewCard;

beforeEach(() => {
	vault = makeTempVault();
	mkdirp(vault.dir, "Courses/1DL042");
	const app = createTestApp(vault.dir);
	plugin = new AutoMoverPlugin(app as never, { id: "auto-mover" } as never);
	plugin.settings = buildSettings({
		schemaVersion: 3,
		showDestinationPreview: true,
		rules: [new Rule({ matchType: "tag", tags: ["^#course/([^/]+)"] }, "Courses/$1")],
	});
	plugin.saveData = vi.fn(async () => {});
	movingUtil.init(app as never);
	view = new MarkdownView(new TFile("Inbox/Lecture.md"), "Notes");
	app.workspace.activeView = view;
	card = new DestinationPreviewCard(plugin);
	plugin.destinationPreview = card;
	card.register();
});

afterEach(() => {
	card.unload();
	vi.restoreAllMocks();
	vault.cleanup();
});

const cardEl = () => view.contentEl.querySelector(".amr-dest-card") as HTMLElement | null;

function typeNote(text: string): void {
	view.setViewData(text);
	card.refresh();
}

describe("destination preview card", () => {
	it("stays hidden until a typed tag matches a rule", () => {
		expect(cardEl()).toBeNull();
		typeNote("Notes #course/1DL042");
		expect(cardEl()?.classList.contains("is-ok")).toBe(true);
		expect(cardEl()?.getAttribute("role")).toBe("status");
		expect(cardEl()?.querySelector(".amr-dest-headline")?.textContent).toBe("Will move to");
		const segments = Array.from(cardEl()?.querySelectorAll(".amr-dest-segment") ?? []).map((s) => s.textContent);
		expect(segments).toEqual(["Courses", "1DL042"]);
	});

	it("turns orange and labels new folders for a course folder that doesn't exist", () => {
		typeNote("#course/1DL999");
		expect(cardEl()?.classList.contains("is-create")).toBe(true);
		const fresh = cardEl()?.querySelector(".amr-dest-segment.is-new");
		expect(fresh?.textContent).toBe("1DL999new");
		expect(cardEl()?.querySelector(".amr-dest-detail")?.textContent).toContain("will be created");
	});

	it("reads tags from the frontmatter as they are typed", () => {
		typeNote("---\ntags: [course/1DL042]\n---\nbody");
		expect(cardEl()?.classList.contains("is-ok")).toBe(true);
	});

	it("hides when the matching tag is removed again", () => {
		typeNote("#course/1DL042");
		typeNote("no tags");
		expect(cardEl()).toBeNull();
		expect(view.contentEl.classList.contains("amr-dest-host")).toBe(false);
	});

	it("close hides it until the destination changes", () => {
		typeNote("#course/1DL042");
		(cardEl()?.querySelector(".amr-dest-close") as HTMLButtonElement).click();
		expect(cardEl()).toBeNull();
		typeNote("#course/1DL042 more text");
		expect(cardEl()).toBeNull();
		typeNote("#course/1DL999");
		expect(cardEl()).not.toBeNull();
	});

	it("shows no card when you open a note that is already in its folder", () => {
		view.file = new TFile("Courses/1DL042/Filed.md");
		typeNote("#course/1DL042");
		expect(cardEl()).toBeNull();
	});

	it("turns into 'Already in its folder' once the note it was showing for has moved", () => {
		typeNote("#course/1DL042");
		const file = view.file as TFile;
		file.path = "Courses/1DL042/Lecture.md"; // what a move does to the same TFile
		card.refresh();
		expect(cardEl()?.querySelector(".amr-dest-headline")?.textContent).toBe("Already in its folder");
		expect(cardEl()?.classList.contains("is-ok")).toBe(true);
	});

	it("goes away when the setting is turned off", async () => {
		typeNote("#course/1DL042");
		plugin.settings.showDestinationPreview = false;
		await plugin.saveSettings();
		expect(cardEl()).toBeNull();
	});

	it("is never shown while the setting is off (the default)", () => {
		plugin.settings = buildSettings({ schemaVersion: 3, rules: plugin.settings.rules });
		typeNote("#course/1DL042");
		expect(cardEl()).toBeNull();
	});
});
