#!/usr/bin/env node
// Opt-in git hook installer. Run via `pnpm run setup:hooks`.
// We deliberately do NOT auto-install on `pnpm install` — auto-mutating a
// contributor's git config is surprising and breaks sandboxed CI containers.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const hooksDir = resolve(repoRoot, ".githooks");

if (!existsSync(hooksDir)) {
	console.error(`No .githooks directory at ${hooksDir}`);
	process.exit(1);
}

execFileSync("git", ["config", "core.hooksPath", ".githooks"], {
	cwd: repoRoot,
	stdio: "inherit",
});

// Ensure exec bit is set where the FS supports it.
try {
	execFileSync("git", ["update-index", "--chmod=+x", ".githooks/pre-commit"], {
		cwd: repoRoot,
		stdio: "inherit",
	});
} catch {
	// Ignore on Windows — NTFS will happily execute shebang scripts through git bash.
}

console.log("Git hooks enabled. Use `git config --unset core.hooksPath` to disable.");
