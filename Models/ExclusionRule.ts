export class ExclusionRule {
	public regex: string;
	constructor(regex?: string) {
		this.regex = regex || "";
	}
}
