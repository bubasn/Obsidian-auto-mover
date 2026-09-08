import type { MatchStrategy } from "Models/MatchStrategy";
import type { ExclusionRule } from "Models/ExclusionRule";
import type { Rule } from "Models/Rule";
import { CURRENT_SCHEMA_VERSION } from "./Migrations";

export interface AutoMoverSettings {
	schemaVersion: number;
	moveOnOpen: boolean;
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
	collapseSections: {
		tutorial: boolean;
	};
}

export const DEFAULT_SETTINGS: Partial<AutoMoverSettings> = {
	schemaVersion: CURRENT_SCHEMA_VERSION,
	moveOnOpen: true,
	rules: [],
	exclusionRules: [],
	automaticMoving: false,
	timer: null,
	debugLogging: false,
	fuzzyFolderMatching: true,
	defaultMatchStrategy: "startsWith",
	autoCreateFolders: true,
	templatesFolder: "",
	collapseSections: {
		tutorial: false,
	},
};
