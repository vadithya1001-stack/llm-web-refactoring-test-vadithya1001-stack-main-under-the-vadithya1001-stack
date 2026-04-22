import { createHash } from "crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, schema } from "../db";
import { loginUser } from "./auth.service";
import { generateId, hashPassword, isLegacyHash, verifyPassword } from "./utils";

const { users } = schema;

/**
 * These tests document two vulnerabilities that existed in the original code
 * and assert the fixes still behave correctly:
 *
 *  1. Credential storage — SHA-256 with a static salt ("salt") for all users.
 *     Fast to crack and shares a salt, so rainbow tables are effective.
 *  2. JWT trust — a hardcoded fallback secret meant anyone with the source
 *     could forge tokens. Fixed in middleware/auth.ts; covered implicitly by
 *     the existing session-validation tests against a process-scoped secret.
 */

const legacySha256 = (password: string) =>
	createHash("sha256")
		.update(`${password}salt`)
		.digest("hex");

async function insertUserWithHash(hash: string) {
	const id = generateId();
	const email = `user-${id}@example.com`;
	const username = `user-${id}`;
	await db.insert(users).values({
		id,
		email,
		username,
		displayName: "Legacy User",
		passwordHash: hash,
		role: "user",
	});
	return { id, email, username };
}

describe("credential storage hardening", () => {
	it("new hashes are NOT raw SHA-256 of password + static salt (vulnerability gone)", async () => {
		const password = "password123";
		const modern = await hashPassword(password);

		expect(modern.startsWith("scrypt$")).toBe(true);
		expect(modern).not.toBe(legacySha256(password));
		expect(isLegacyHash(modern)).toBe(false);
	});

	it("two scrypt hashes of the same password differ (per-user salt)", async () => {
		const a = await hashPassword("password123");
		const b = await hashPassword("password123");
		expect(a).not.toBe(b);
	});

	it("verifyPassword still accepts legacy SHA-256 hashes (backwards compatible)", async () => {
		const password = "legacypass";
		const legacyHash = legacySha256(password);
		expect(isLegacyHash(legacyHash)).toBe(true);
		expect(await verifyPassword(password, legacyHash)).toBe(true);
		expect(await verifyPassword("wrong", legacyHash)).toBe(false);
	});

	it("verifyPassword accepts scrypt hashes", async () => {
		const password = "newpass";
		const modern = await hashPassword(password);
		expect(await verifyPassword(password, modern)).toBe(true);
		expect(await verifyPassword("wrong", modern)).toBe(false);
	});

	it("login with a legacy SHA-256 hash succeeds AND upgrades the stored hash in place", async () => {
		// Simulate a user seeded under the old scheme.
		const password = "legacypass";
		const { id, email } = await insertUserWithHash(legacySha256(password));

		const result = await loginUser({ email, password });
		expect(result.userId).toBe(id);

		const row = await db.select().from(users).where(eq(users.id, id)).get();
		expect(row).toBeDefined();
		// After login, the stored hash must have been silently upgraded.
		expect(row?.passwordHash.startsWith("scrypt$")).toBe(true);
		// And still verifies against the original password.
		expect(await verifyPassword(password, row?.passwordHash ?? "")).toBe(true);
	});

	it("login rejects a wrong password even when the stored hash is legacy", async () => {
		const { email } = await insertUserWithHash(legacySha256("correctpass"));
		await expect(loginUser({ email, password: "wrongpass" })).rejects.toThrow(
			"Invalid email or password",
		);
	});
});
