import type { MatchStrategy } from "Models/MatchStrategy";
import type { ExclusionRule } from "Models/ExclusionRule";
import type { Rule } from "Models/Rule";
import { CURRENT_SCHEMA_VERSION, migrateSettings } from "./Migrations";

export interface AutoMoverSettings {
	schemaVersion: number;
	moveOnOpen: boolean;
	moveOnSave: boolean;
	/** Ordered top-level rules - first match wins. Each can carry its own sub-rules, of any match type, to any depth. */
	rules: Rule[];
	/** Flat, single-condition "never move this note" checks - tried before any rule. */
	exclusionRules: ExclusionRule[];
	automaticMoving: boolean;
	timer: number | null; // in miliseconds
	debugLogging: boolean;
	/** Global on/off switch for fuzzy folder matching (Feature 1). Off = exact-path/create-if-missing, as before. */
	fuzzyFolderMatching: boolean;
	/** Global default match strategy used when a rule doesn't specify its own. */
	defaultMatchStrategy: MatchStrategy;
	/** Global default for whether a move may create missing destination folders. Each rule's ⚙ options can override this. Off = skip the move (fail-safe) instead of creating anything. */
	autoCreateFolders: boolean;
	/** Restricts the folder-note template picker (a rule's ⚙ options) to files inside this folder. Empty = search the whole vault. */
	templatesFolder: string;
	/** Whether a note that *isn't* moved (ambiguous match, duplicate name, missing folder, etc.) also raises a Notice popup. Off by default - these are still logged to the console; only a successful move gets a Notice. */
	notifyOnSkip: boolean;
	/** Show a card in the open note saying which folder the rules would move it to, updated as you type. Off by default. */
	showDestinationPreview: boolean;
	collapseSections: {
		tutorial: boolean;
	};
}

export const DEFAULT_SETTINGS: Partial<AutoMoverSettings> = {
	schemaVersion: CURRENT_SCHEMA_VERSION,
	moveOnOpen: true,
	moveOnSave: false,
	rules: [],
	exclusionRules: [],
	automaticMoving: false,
	timer: null,
	debugLogging: false,
	fuzzyFolderMatching: true,
	defaultMatchStrategy: "startsWith",
	autoCreateFolders: true,
	templatesFolder: "",
	notifyOnSkip: false,
	showDestinationPreview: false,
	collapseSections: {
		tutorial: false,
	},
};

/**
 * Builds the live settings object from whatever `loadData()` returned. The raw data is
 * migrated *before* the defaults are merged in: DEFAULT_SETTINGS carries the current
 * `schemaVersion`, so merging first made old (unversioned) data look already-current
 * and skipped the migration, silently dropping every old rule. The defaults are also
 * deep-copied so the live settings never share the default `rules`/`exclusionRules`
 * arrays.
 */
export function buildSettings(loaded: unknown): AutoMoverSettings {
	const defaults = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
	return Object.assign(defaults, migrateSettings(loaded ?? {}));
}
