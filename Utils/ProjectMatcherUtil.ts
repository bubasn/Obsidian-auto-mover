import { ProjectRule } from "Models/ProjectRule";

class ProjectMatcherUtil {
	private static instance: ProjectMatcherUtil;
	private constructor() {}

	public static getInstance(): ProjectMatcherUtil {
		if (!ProjectMatcherUtil.instance) {
			ProjectMatcherUtil.instance = new ProjectMatcherUtil();
		}
		return ProjectMatcherUtil.instance;
	}

	public getMatchingProjectRule(projectName: string, projectRules: ProjectRule[]): ProjectRule | null {
		for (const projectRule of projectRules) {
			if (projectRule.projectName === projectName) {
				return projectRule;
			}
		}
		return null;
	}

	public constructProjectDestinationPath(projectRule: ProjectRule, subPath: string): string {
		let projectFolder = projectRule.folder;
		if (!projectFolder.endsWith("/")) {
			projectFolder += "/";
		}
		return projectFolder + subPath;
	}
}
const projectMatcherUtil = ProjectMatcherUtil.getInstance();
export default projectMatcherUtil;
