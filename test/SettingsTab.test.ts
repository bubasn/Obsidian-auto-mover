// @vitest-environment happy-dom
/**
 * Renders the real settings tab into happy-dom (Obsidian's DOM helpers come from the
 * shim) and checks structure, labels and the main interactions. It can't check how the
 * tab looks in Obsidian's themes - see the manual cases for that.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AutoMoverPlugin from "main";
import { createTestApp, installDomHelpers } from "obsidian";
import { Rule } from "Models/Rule";
import { ExclusionRule } from "Models/ExclusionRule";
import { buildSettings } from "Settings/Settings";
import { SettingsTab } from "Settings/SettingsTab";
import { defaultPatternBuilder } from "Models/Matcher";
import movingUtil from "Utils/MovingUtil";
import { makeTempVault, mkdirp } from "./testUtils";

installDomHelpers();

let vault: ReturnType<typeof makeTempVault>;
let plugin: AutoMoverPlugin;
let tab: SettingsTab;
let root: HTMLElement;

function render(settings: Record<string, unknown> = {}): void {
	const app = createTestApp(vault.dir);
	plugin = new AutoMoverPlugin(app as never, { id: "auto-mover" } as never);
	plugin.settings = buildSettings({ schemaVersion: 3, ...settings });
	plugin.saveData = vi.fn(async () => {});
	movingUtil.init(app as never); // also initialises the folder resolver the preview uses
	tab = new SettingsTab(app as never, plugin);
	tab.display();
	root = tab.containerEl;
	document.body.appendChild(root);
}

function type(input: HTMLInputElement, value: string, event: "input" | "change" = "input"): void {
	input.value = value;
	input.dispatchEvent(new Event(event));
}

beforeEach(() => {
	vault = makeTempVault();
	mkdirp(vault.dir, "Archive");
});

afterEach(() => {
	root?.remove();
	vi.restoreAllMocks();
	vault.cleanup();
});

const sample = () => ({
	rules: [
		new Rule({ matchType: "fileName", pattern: "^Invoice" }, "Finance", [new Rule({ matchType: "tag", tags: ["^#paid$"] }, "Paid")]),
		new Rule({ matchType: "tag", tags: ["^#work$", "^#job$"], matchMode: "all" }, "Work"),
		new Rule({ matchType: "fileName", pattern: "" }, ""),
	],
	exclusionRules: [new ExclusionRule({ matchType: "fileName", pattern: "^Templates/" })],
});

describe("settings tab layout", () => {
	it("puts the essentials first: when to move, test, rules, exclusions, then collapsed advanced and help", () => {
		render(sample());
		const headings = Array.from(root.querySelectorAll(".setting-item-heading:not(summary) .setting-item-name, summary"))
			.map((el) => el.textContent ?? "")
			.filter((t) => ["When to move", "Rules", "Exclusions", "Test a note", "Advanced", "How matching works"].some((h) => t.startsWith(h)));
		expect(headings).toEqual(["When to move", "Test a note", "Rules (3)", "Exclusions (1)", "Advanced", "How matching works"]);
		const advanced = Array.from(root.querySelectorAll("details")).find((d) => d.querySelector("summary")?.textContent === "Advanced");
		expect(advanced?.open).toBe(false);
		expect(advanced?.textContent).toContain("Fuzzy folder matching");
		expect(advanced?.textContent).toContain("Export or import settings");
	});

	it("gives every field a label and every button a name", () => {
		render(sample());
		const unlabeled = Array.from(root.querySelectorAll("input, select")).filter((el) => {
			if (el.getAttribute("aria-label")) return false;
			if (el.id && root.querySelector(`label[for="${el.id}"]`)) return false;
			if (el.closest("label")) return false;
			if (el.closest(".setting-item")) return false; // Obsidian Setting rows label their controls with the row name
			return true;
		});
		expect(unlabeled.map((el) => el.outerHTML)).toEqual([]);
		const unnamed = Array.from(root.querySelectorAll("button")).filter(
			(b) => !(b.textContent ?? "").trim() && !b.getAttribute("aria-label") && !b.getAttribute("title"),
		);
		expect(unnamed.map((b) => b.outerHTML)).toEqual([]);
	});

	it("uses real buttons (keyboard-reachable) for 'Type regex instead' style links", () => {
		render({ rules: [Object.assign(new Rule(), { patternBuilder: defaultPatternBuilder(), folderBuilder: { base: "", subfolder: false } })] });
		const links = Array.from(root.querySelectorAll(".amr-mode-link"));
		expect(links.length).toBeGreaterThan(0);
		expect(links.every((l) => l.tagName === "BUTTON")).toBe(true);
	});

	it("shows the 'needs a condition and a folder' message on an incomplete rule, not only an orange border", () => {
		render(sample());
		const topLevel = Array.from((root.querySelector(".amr-rule-list") as HTMLElement).children).filter((c) => c.classList.contains("amr-card"));
		const incomplete = topLevel[2] as HTMLElement;
		expect(incomplete.classList.contains("is-invalid")).toBe(true);
		const body = Array.from(incomplete.children).find((c) => c.classList.contains("amr-card-body")) as HTMLElement;
		const msg = Array.from(body.children).find((c) => c.classList.contains("amr-invalid-msg"));
		expect(msg?.textContent).toContain("Needs a complete match condition");
	});
});

describe("unreadable data.json banner (OPEN-12)", () => {
	it("warns at the top of the tab that changes aren't saved", () => {
		render();
		expect(root.querySelector(".mod-warning[role=alert]")).toBeNull();
		plugin.settingsUnreadable = true;
		tab.display();
		expect(root.querySelector(".mod-warning[role=alert]")?.textContent).toContain("changes are not saved");
	});
});

describe("settings tab interactions", () => {
	it("reorders rules with the arrow keys on the drag handle", () => {
		const settings = sample();
		render(settings);
		const [first, second] = plugin.settings.rules;
		const handle = root.querySelector(".amr-rule-list > .amr-card > .amr-card-header > .amr-drag-handle") as HTMLButtonElement;
		handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
		expect(plugin.settings.rules[0]).toBe(second);
		expect(plugin.settings.rules[1]).toBe(first);
		expect(root.querySelector(".amr-rule-list > .amr-card .amr-card-index")?.textContent).toBe("#1");
	});

	it("collapse toggles report their state with aria-expanded", () => {
		render(sample());
		const toggle = root.querySelector(".amr-collapse-toggle") as HTMLButtonElement;
		expect(toggle.getAttribute("aria-expanded")).toBe("true");
		toggle.click();
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		expect(plugin.settings.rules[0].cardCollapsed).toBe(true);
	});

	it("'Test a note' marks the matching rule with a text badge, not only a colour", () => {
		render(sample());
		const input = root.querySelector('[aria-label="Test a note"] input') as HTMLInputElement;
		type(input, "Invoice 3.md");
		const firstCard = root.querySelector(".amr-rule-list > .amr-card") as HTMLElement;
		expect(firstCard.classList.contains("is-preview-match")).toBe(true);
		expect(firstCard.querySelector(".amr-card-badge")?.textContent).toContain("Matches");
		expect(root.querySelector(".amr-preview-result")?.textContent).toContain("Rule #1 matches");
	});

	it("'Show where a note will go' is off by default and saves when turned on", () => {
		render(sample());
		const setting = Array.from(root.querySelectorAll(".setting-item")).find((el) => el.textContent?.startsWith("Show where a note will go"));
		const toggle = setting?.querySelector('input[type="checkbox"]') as HTMLInputElement;
		expect(toggle.checked).toBe(false);
		toggle.checked = true;
		toggle.dispatchEvent(new Event("change"));
		expect(plugin.settings.showDestinationPreview).toBe(true);
		expect(plugin.saveData).toHaveBeenCalled();
	});

	it("doesn't save a half-typed timer value ('5:00' used to become 5 hours)", () => {
		render({ automaticMoving: true, timer: 300000 });
		const timer = root.querySelector(".timer-setting input:not([type=checkbox])") as HTMLInputElement;
		type(timer, "5:00");
		expect(plugin.settings.timer).toBe(300000);
		expect(timer.getAttribute("aria-invalid")).toBe("true");
		type(timer, "00:10:00");
		expect(plugin.settings.timer).toBe(600000);
	});

	it("an exclusion built from a folder name excludes that folder's contents", () => {
		const exclusion = new ExclusionRule();
		exclusion.patternBuilder = defaultPatternBuilder();
		render({ exclusionRules: [exclusion] });
		const sections = root.querySelectorAll(".amr-section");
		const exclusionCard = Array.from(sections).find((s) => s.textContent?.includes("Exclusions ("))?.querySelector(".amr-card") as HTMLElement;
		type(exclusionCard.querySelector(".amr-simple-builder-row input") as HTMLInputElement, "Archive", "change");
		expect(new RegExp(plugin.settings.exclusionRules[0].pattern).test("Archive/old.md")).toBe(true);
	});

	it("duplicating an exclusion makes an independent copy", () => {
		const exclusion = new ExclusionRule({ matchType: "fileName", pattern: "^A$", patternBuilder: { mode: "exact", base: "A" } });
		exclusion.name = "Keep A";
		render({ exclusionRules: [exclusion] });
		const dup = Array.from(root.querySelectorAll("button")).find((b) => b.getAttribute("title") === "Duplicate exclusion") as HTMLButtonElement;
		dup.click();
		const [original, copy] = plugin.settings.exclusionRules;
		expect(copy.name).toBe("Keep A");
		expect(copy.patternBuilder).not.toBe(original.patternBuilder);
	});
});

describe("styles.css (computed by happy-dom)", () => {
	function withStyles(html: string): void {
		const style = document.createElement("style");
		style.id = "amr-test-styles";
		style.textContent = fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8");
		document.head.appendChild(style);
		document.body.innerHTML = html;
	}
	afterEach(() => {
		document.getElementById("amr-test-styles")?.remove();
		document.body.innerHTML = "";
	});

	it("shows the incomplete-rule message only on an incomplete card", () => {
		withStyles(
			`<div class="amr-settings"><div class="amr-card is-invalid"><div class="amr-card-body"><div class="amr-invalid-msg" id="a">x</div></div></div>` +
				`<div class="amr-card"><div class="amr-card-body"><div class="amr-invalid-msg" id="b">y</div></div></div></div>`,
		);
		expect(getComputedStyle(document.getElementById("a")!).display).toBe("block");
		expect(getComputedStyle(document.getElementById("b")!).display).toBe("none");
	});

	it("only restyles <summary> inside this settings tab", () => {
		withStyles(`<div class="amr-settings"><details><summary id="in">a</summary></details></div><details><summary id="out">b</summary></details>`);
		expect(getComputedStyle(document.getElementById("in")!).listStyle).toContain("none");
		expect(getComputedStyle(document.getElementById("out")!).listStyle).not.toContain("none");
	});
});
