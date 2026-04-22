import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { validateSessionToken } from "./auth";

/**
 * Proves the JWT trust-establishment fix.
 *
 * Before: middleware/auth.ts fell back to the literal string
 *   "chirp-grpc-jwt-secret-key-at-least-32-chars"
 * when GRPC_JWT_SECRET was unset, so any attacker with access to the (public)
 * source tree could sign arbitrary sessions.
 *
 * After: if the env var is unset we generate an ephemeral per-process secret,
 * so the well-known string no longer opens the door.
 */

describe("JWT secret hardening", () => {
	it("rejects a token signed with the previously-hardcoded fallback secret", () => {
		const LEAKED_DEFAULT = "chirp-grpc-jwt-secret-key-at-least-32-chars";
		const forged = jwt.sign(
			{ userId: "attacker", username: "attacker", role: "admin" },
			LEAKED_DEFAULT,
			{ expiresIn: 3600 },
		);

		expect(() => validateSessionToken(forged)).toThrow(/Invalid or expired session token/);
	});

	it("rejects a token signed with an arbitrary attacker-chosen secret", () => {
		const forged = jwt.sign(
			{ userId: "attacker", username: "attacker", role: "admin" },
			"some-other-secret",
			{ expiresIn: 3600 },
		);
		expect(() => validateSessionToken(forged)).toThrow();
	});
});
