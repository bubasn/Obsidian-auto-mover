import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export function makeTempVault(): { dir: string; cleanup: () => void } {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "automover-test-"));
	return {
		dir,
		cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
	};
}

export function mkdirp(base: string, relPath: string): void {
	fs.mkdirSync(path.join(base, relPath), { recursive: true });
}

export function writeFile(base: string, relPath: string, content = ""): void {
	fs.mkdirSync(path.dirname(path.join(base, relPath)), { recursive: true });
	fs.writeFileSync(path.join(base, relPath), content);
}

export function exists(base: string, relPath: string): boolean {
	return fs.existsSync(path.join(base, relPath));
}

export function readFile(base: string, relPath: string): string {
	return fs.readFileSync(path.join(base, relPath), "utf8");
}
