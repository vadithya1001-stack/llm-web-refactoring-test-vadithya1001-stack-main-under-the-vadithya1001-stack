import { status as grpcStatus } from "@grpc/grpc-js";

/**
 * Unified error taxonomy.
 *
 * Prior to this module each handler encoded errors ad-hoc — some returned
 * `{ success: false, error }`, some let raw Error objects bubble, some
 * swallowed errors and returned a default value. That made operator triage
 * impossible: a 500 might be a missing row, a permission denial, or a real
 * bug, and you could not tell them apart from logs or the client.
 *
 * `AppError` is the single currency services throw. Each code maps deterministically
 * to a gRPC status code. Handlers can translate it into whatever response
 * contract they need without losing the original classification.
 */
export type ErrorCode =
	| "NOT_FOUND"
	| "INVALID_ARGUMENT"
	| "UNAUTHENTICATED"
	| "PERMISSION_DENIED"
	| "ALREADY_EXISTS"
	| "FAILED_PRECONDITION"
	| "INTERNAL";

export class AppError extends Error {
	readonly code: ErrorCode;
	readonly details?: Record<string, unknown>;

	constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
		super(message);
		this.name = "AppError";
		this.code = code;
		this.details = details;
	}

	static notFound(message: string, details?: Record<string, unknown>) {
		return new AppError("NOT_FOUND", message, details);
	}
	static invalidArgument(message: string, details?: Record<string, unknown>) {
		return new AppError("INVALID_ARGUMENT", message, details);
	}
	static unauthenticated(message: string, details?: Record<string, unknown>) {
		return new AppError("UNAUTHENTICATED", message, details);
	}
	static permissionDenied(message: string, details?: Record<string, unknown>) {
		return new AppError("PERMISSION_DENIED", message, details);
	}
	static alreadyExists(message: string, details?: Record<string, unknown>) {
		return new AppError("ALREADY_EXISTS", message, details);
	}
	static failedPrecondition(message: string, details?: Record<string, unknown>) {
		return new AppError("FAILED_PRECONDITION", message, details);
	}
	static internal(message: string, details?: Record<string, unknown>) {
		return new AppError("INTERNAL", message, details);
	}
}

/** Map an error code to a gRPC status code. */
export function toGrpcStatus(code: ErrorCode): number {
	switch (code) {
		case "NOT_FOUND":
			return grpcStatus.NOT_FOUND;
		case "INVALID_ARGUMENT":
			return grpcStatus.INVALID_ARGUMENT;
		case "UNAUTHENTICATED":
			return grpcStatus.UNAUTHENTICATED;
		case "PERMISSION_DENIED":
			return grpcStatus.PERMISSION_DENIED;
		case "ALREADY_EXISTS":
			return grpcStatus.ALREADY_EXISTS;
		case "FAILED_PRECONDITION":
			return grpcStatus.FAILED_PRECONDITION;
		case "INTERNAL":
			return grpcStatus.INTERNAL;
	}
}

/**
 * Normalize an unknown throwable into an AppError. Non-AppError exceptions are
 * classified as INTERNAL so they still map cleanly to gRPC status 13.
 */
export function toAppError(err: unknown): AppError {
	if (err instanceof AppError) return err;
	const message = err instanceof Error ? err.message : String(err);
	return AppError.internal(message);
}
