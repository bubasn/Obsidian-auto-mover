import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			obsidian: path.resolve(__dirname, "test/obsidian-shim.ts"),
			Models: path.resolve(__dirname, "Models"),
			Utils: path.resolve(__dirname, "Utils"),
			Settings: path.resolve(__dirname, "Settings"),
			IO: path.resolve(__dirname, "IO"),
			UI: path.resolve(__dirname, "UI"),
			main: path.resolve(__dirname, "main.ts"),
		},
	},
	test: {
		include: ["test/**/*.test.ts"],
	},
});
