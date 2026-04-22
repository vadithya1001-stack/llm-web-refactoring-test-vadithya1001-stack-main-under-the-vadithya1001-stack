import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

// scrypt parameters — interactive-login tier (OWASP 2023 guidance):
// N=2^14 (~16 MB memory), r=8, p=1, 64-byte output.
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_PREFIX = "scrypt$";

/**
 * Generate a simple ID
 */
export function generateId(): string {
	return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Hash password using scrypt (KDF — memory-hard, per-user salt).
 * Format: `scrypt$<saltHex>$<hashHex>`
 */
export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	const derived = (await scryptAsync(password, salt, SCRYPT_KEYLEN, {
		N: SCRYPT_N,
		r: SCRYPT_R,
		p: SCRYPT_P,
	})) as Buffer;
	return `${SCRYPT_PREFIX}${salt.toString("hex")}$${derived.toString("hex")}`;
}

/**
 * Legacy hash detection. Legacy hashes are raw SHA-256 hex (64 chars, no prefix)
 * produced by the pre-migration code. They are still accepted on login, and the
 * caller is expected to upgrade the stored hash via `hashPassword` afterwards.
 */
export function isLegacyHash(stored: string): boolean {
	return !stored.startsWith(SCRYPT_PREFIX) && /^[a-f0-9]{64}$/i.test(stored);
}

/**
 * Verify a password against a stored hash.
 * Accepts both the new scrypt format and the legacy SHA-256+static-salt format
 * so existing seeded users can still log in during the migration window.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	if (stored.startsWith(SCRYPT_PREFIX)) {
		const parts = stored.slice(SCRYPT_PREFIX.length).split("$");
		if (parts.length !== 2) return false;
		const [saltHex, hashHex] = parts;
		const salt = Buffer.from(saltHex, "hex");
		const expected = Buffer.from(hashHex, "hex");
		const derived = (await scryptAsync(password, salt, expected.length, {
			N: SCRYPT_N,
			r: SCRYPT_R,
			p: SCRYPT_P,
		})) as Buffer;
		if (derived.length !== expected.length) return false;
		return timingSafeEqual(derived, expected);
	}

	// Legacy path: SHA-256(password + "salt"), hex.
	if (isLegacyHash(stored)) {
		const legacy = createHash("sha256").update(`${password}salt`).digest();
		const expected = Buffer.from(stored, "hex");
		if (legacy.length !== expected.length) return false;
		return timingSafeEqual(legacy, expected);
	}

	return false;
}

/**
 * Convert Date to protobuf Timestamp
 */
export function toProtoTimestamp(date: Date): { seconds: bigint; nanos: number } {
	const ms = date.getTime();
	return {
		seconds: BigInt(Math.floor(ms / 1000)),
		nanos: (ms % 1000) * 1000000,
	};
}

/**
 * Convert protobuf Timestamp to Date
 */
export function fromProtoTimestamp(timestamp: { seconds: bigint; nanos: number }): Date {
	return new Date(Number(timestamp.seconds) * 1000 + timestamp.nanos / 1000000);
}
