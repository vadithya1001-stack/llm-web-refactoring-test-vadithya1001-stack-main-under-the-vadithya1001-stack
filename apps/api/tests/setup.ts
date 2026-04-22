import { fileURLToPath } from "node:url";
import { beforeEach, vi } from "vitest";

// Mock the database module before any imports.
// This runs once per test file, giving each file an isolated in-memory
// libsql instance. Within a file, tests are isolated by the `beforeEach`
// TRUNCATE below.
vi.mock("../src/db", async () => {
	const { drizzle } = await import("drizzle-orm/libsql");
	const { migrate } = await import("drizzle-orm/libsql/migrator");
	const { createClient } = await import("@libsql/client");
	const schema = await import("@chirp/db-schema");

	const client = createClient({ url: ":memory:" });
	const db = drizzle(client, { schema });

	// Apply the real migrations that prod runs. Previously this file hand-wrote
	// ~100 lines of CREATE TABLE duplicated from schema.ts; any schema change
	// that wasn't mirrored here could either cause tests to silently pass
	// against a stale schema or to fail with unclear errors. Running the real
	// migrations closes that drift and means adding a column requires no test
	// infrastructure edits.
	const migrationsFolder = fileURLToPath(new URL("../../../db/migrations", import.meta.url));
	await migrate(db, { migrationsFolder });

	return { db, schema, client };
});

// Reset data between tests in the same file. Order matters: leaf tables first
// so foreign-key cascades never stall on a referenced parent.
beforeEach(async () => {
	const { client } = await import("../src/db");
	const tables = [
		"audit_logs",
		"reports",
		"notifications",
		"bookmarks",
		"follows",
		"likes",
		"comments",
		"posts",
		"users",
	];
	for (const t of tables) {
		await (client as unknown as { execute: (s: string) => Promise<unknown> }).execute(
			`DELETE FROM ${t}`,
		);
	}
});
