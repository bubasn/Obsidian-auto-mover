export type MatchStrategy = "exact" | "startsWith" | "endsWith" | "contains";

export const MATCH_STRATEGIES: MatchStrategy[] = ["exact", "startsWith", "endsWith", "contains"];

export const MATCH_STRATEGY_LABELS: Record<MatchStrategy, string> = {
	exact: "Exact name",
	startsWith: "Starts with",
	endsWith: "Ends with",
	contains: "Contains",
};
