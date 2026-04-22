import { status as grpcStatus } from "@grpc/grpc-js";
import { describe, expect, it } from "vitest";
import { AppError, toAppError, toGrpcStatus } from "./errors";

describe("error taxonomy", () => {
	it("AppError factories produce the expected codes", () => {
		expect(AppError.notFound("x").code).toBe("NOT_FOUND");
		expect(AppError.invalidArgument("x").code).toBe("INVALID_ARGUMENT");
		expect(AppError.unauthenticated("x").code).toBe("UNAUTHENTICATED");
		expect(AppError.permissionDenied("x").code).toBe("PERMISSION_DENIED");
		expect(AppError.alreadyExists("x").code).toBe("ALREADY_EXISTS");
		expect(AppError.failedPrecondition("x").code).toBe("FAILED_PRECONDITION");
		expect(AppError.internal("x").code).toBe("INTERNAL");
	});

	it("maps every code to the matching gRPC status", () => {
		expect(toGrpcStatus("NOT_FOUND")).toBe(grpcStatus.NOT_FOUND);
		expect(toGrpcStatus("INVALID_ARGUMENT")).toBe(grpcStatus.INVALID_ARGUMENT);
		expect(toGrpcStatus("UNAUTHENTICATED")).toBe(grpcStatus.UNAUTHENTICATED);
		expect(toGrpcStatus("PERMISSION_DENIED")).toBe(grpcStatus.PERMISSION_DENIED);
		expect(toGrpcStatus("ALREADY_EXISTS")).toBe(grpcStatus.ALREADY_EXISTS);
		expect(toGrpcStatus("FAILED_PRECONDITION")).toBe(grpcStatus.FAILED_PRECONDITION);
		expect(toGrpcStatus("INTERNAL")).toBe(grpcStatus.INTERNAL);
	});

	it("normalises unknown throwables to INTERNAL AppError", () => {
		const wrapped = toAppError(new Error("boom"));
		expect(wrapped).toBeInstanceOf(AppError);
		expect(wrapped.code).toBe("INTERNAL");
		expect(wrapped.message).toBe("boom");

		const passthrough = toAppError(AppError.notFound("x"));
		expect(passthrough.code).toBe("NOT_FOUND");

		const strLike = toAppError("weird");
		expect(strLike.code).toBe("INTERNAL");
		expect(strLike.message).toBe("weird");
	});

	it("preserves details for structured error reporting", () => {
		const err = AppError.invalidArgument("bad input", { field: "email" });
		expect(err.details).toEqual({ field: "email" });
	});
});
