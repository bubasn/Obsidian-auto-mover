import type { MatchStrategy } from "Models/MatchStrategy";
import type { ExclusionRule } from "Models/ExclusionRule";
import type { MovingRule } from "Models/MovingRule";
import { ProjectRule } from "Models/ProjectRule";
import type { TagRule } from "Models/TagRule";
import { CURRENT_SCHEMA_VERSION } from "./Migrations";

export interface AutoMoverSettings {
	schemaVersion: number;
	moveOnOpen: boolean;
	movingRules: MovingRule[];
	exclusionRules: ExclusionRule[];
	tagRules: TagRule[];
	projectRules: ProjectRule[];
	automaticMoving: boolean;
	timer: number | null; // in miliseconds
	debugLogging: boolean;
	/** Global on/off switch for fuzzy folder matching (Feature 1). Off = exact-path/create-if-missing, as before. */
	fuzzyFolderMatching: boolean;
	/** Global default match strategy used when a rule doesn't specify its own. */
	defaultMatchStrategy: MatchStrategy;
	collapseSections: {
		tutorial: boolean;
		movingRules: boolean;
		exclusionRules: boolean;
		tagRules: boolean;
		projectRules: boolean;
	};
}

export const DEFAULT_SETTINGS: Partial<AutoMoverSettings> = {
	schemaVersion: CURRENT_SCHEMA_VERSION,
	moveOnOpen: true,
	movingRules: [],
	exclusionRules: [],
	tagRules: [],
	projectRules: [],
	automaticMoving: false,
	timer: null,
	debugLogging: false,
	fuzzyFolderMatching: true,
	defaultMatchStrategy: "startsWith",
	collapseSections: {
		tutorial: false,
		movingRules: false,
		exclusionRules: false,
		tagRules: false,
		projectRules: false,
	},
};
