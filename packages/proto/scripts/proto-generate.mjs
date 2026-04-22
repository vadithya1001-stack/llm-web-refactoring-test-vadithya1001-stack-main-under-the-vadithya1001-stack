#!/usr/bin/env node
// Cross-platform wrapper for `protoc` + `protoc-gen-ts`.
// On Windows, pnpm installs the plugin as a `.CMD` shim; passing the
// extensionless path to protoc fails with "%1 is not a valid Win32 application".
// This script resolves the correct plugin path per platform and invokes protoc.

import { spawnSync } from "node:child_process";
import { readdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(__dirname, "..");
const binDir = resolve(packageRoot, "node_modules", ".bin");
const isWindows = process.platform === "win32";

const pluginName = isWindows ? "protoc-gen-ts.CMD" : "protoc-gen-ts";
const protocName = isWindows ? "protoc.CMD" : "protoc";

const pluginPath = resolve(binDir, pluginName);
const protocPath = resolve(binDir, protocName);

if (!existsSync(pluginPath)) {
	console.error(`protoc-gen-ts plugin not found at ${pluginPath}`);
	process.exit(1);
}
if (!existsSync(protocPath)) {
	console.error(`protoc not found at ${protocPath}`);
	process.exit(1);
}

const protosDir = resolve(packageRoot, "protos");
const outDir = resolve(packageRoot, "generated");
const protoFiles = readdirSync(protosDir)
	.filter((f) => f.endsWith(".proto"))
	.map((f) => resolve(protosDir, f));

const args = [
	`--plugin=protoc-gen-ts=${pluginPath}`,
	"--ts_out",
	outDir,
	"--proto_path",
	protosDir,
	...protoFiles,
];

// On Windows, spawning a .CMD/.BAT file requires shell: true.
const result = spawnSync(protocPath, args, { stdio: "inherit", shell: isWindows });
if (result.error) {
	console.error(result.error);
	process.exit(1);
}
process.exit(result.status ?? 1);
