import { randomBytes } from "node:crypto";
import type { GrpcSessionPayload } from "@chirp/shared-types";
import jwt from "jsonwebtoken";

/**
 * JWT secret resolution.
 *
 * The previous code used a hardcoded fallback string — anyone with the source
 * could forge session tokens. We now require an explicit secret in production;
 * in dev/test we fall back to an ephemeral per-process secret so sessions are
 * invalidated on restart (safer default than a well-known constant).
 */
function resolveJwtSecret(): string {
	const fromEnv = process.env.GRPC_JWT_SECRET;
	if (fromEnv && fromEnv.length >= 32) return fromEnv;

	if (process.env.NODE_ENV === "production") {
		throw new Error(
			"GRPC_JWT_SECRET environment variable must be set (min 32 chars) in production",
		);
	}

	const ephemeral = randomBytes(32).toString("hex");
	console.warn(
		"[auth] GRPC_JWT_SECRET not set — using an ephemeral dev secret; sessions won't survive restart.",
	);
	return ephemeral;
}

const JWT_SECRET = resolveJwtSecret();

export interface AuthContext {
	userId: string;
	username: string;
	role: "user" | "admin" | "moderator";
}

/**
 * Validates a session token and returns the auth context
 */
export function validateSessionToken(token: string): AuthContext {
	try {
		const decoded = jwt.verify(token, JWT_SECRET) as GrpcSessionPayload;
		return {
			userId: decoded.userId,
			username: decoded.username,
			role: decoded.role,
		};
	} catch (_error) {
		throw new Error("Invalid or expired session token");
	}
}

/**
 * Creates a session token from auth context
 */
export function createSessionToken(
	context: AuthContext,
	expiresInSeconds: number = 7 * 24 * 60 * 60,
): string {
	return jwt.sign(
		{
			userId: context.userId,
			username: context.username,
			role: context.role,
		},
		JWT_SECRET,
		{ expiresIn: expiresInSeconds },
	);
}

/**
 * Requires authentication - throws if token is invalid
 */
export function requireAuth(token: string | undefined): AuthContext {
	if (!token) {
		throw new Error("Authentication required");
	}
	return validateSessionToken(token);
}

/**
 * Requires admin or moderator role
 */
export function requireAdmin(context: AuthContext): void {
	if (context.role !== "admin" && context.role !== "moderator") {
		throw new Error("Admin access required");
	}
}

/**
 * Requires admin role specifically
 */
export function requireSuperAdmin(context: AuthContext): void {
	if (context.role !== "admin") {
		throw new Error("Super admin access required");
	}
}

export { JWT_SECRET };
