import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withObservability } from "./grpc/with-observability";
import { getTraceContext, getTraceId, logger, newTraceId, runWithTrace } from "./observability";

describe("observability — trace context", () => {
	it("outside a trace scope, traceId is undefined", () => {
		expect(getTraceId()).toBeUndefined();
		expect(getTraceContext()).toBeUndefined();
	});

	it("runWithTrace makes the trace ID visible to sync + async callees", async () => {
		const tid = newTraceId();
		await runWithTrace({ traceId: tid, service: "AuthService", method: "login" }, async () => {
			expect(getTraceId()).toBe(tid);
			await Promise.resolve();
			// ALS survives the microtask boundary — this is the property we rely on
			// to propagate the trace ID through the service layer without threading.
			expect(getTraceContext()?.method).toBe("login");
		});
		expect(getTraceId()).toBeUndefined(); // cleared on exit
	});

	it("newTraceId produces 16 hex chars and is unique enough", () => {
		const ids = new Set(Array.from({ length: 1000 }, () => newTraceId()));
		expect(ids.size).toBe(1000);
		for (const id of ids) expect(id).toMatch(/^[0-9a-f]{16}$/);
	});
});

describe("observability — structured logger", () => {
	const logs: string[] = [];
	let spyInfo: ReturnType<typeof vi.spyOn>;
	let spyError: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		logs.length = 0;
		spyInfo = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
			logs.push(String(line));
		});
		spyError = vi.spyOn(console, "error").mockImplementation((line: unknown) => {
			logs.push(String(line));
		});
	});

	afterEach(() => {
		spyInfo.mockRestore();
		spyError.mockRestore();
	});

	it("every log line carries the trace ID when inside a trace scope", async () => {
		await runWithTrace({ traceId: "trace-abc", service: "x", method: "y" }, async () => {
			logger.info("hello", { extra: 1 });
			logger.error("bye");
		});
		const parsed = logs.map((l) => JSON.parse(l));
		expect(parsed[0]).toMatchObject({
			level: "info",
			message: "hello",
			traceId: "trace-abc",
			service: "x",
			method: "y",
			extra: 1,
		});
		expect(parsed[1]).toMatchObject({ level: "error", message: "bye", traceId: "trace-abc" });
	});
});

describe("withObservability wrapper", () => {
	it("runs the wrapped method inside a fresh trace scope and logs start/end", async () => {
		const logs: string[] = [];
		const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
			logs.push(String(line));
		});
		try {
			const handler = withObservability("TestService", {
				async doThing() {
					// The inner call MUST see a trace ID.
					expect(getTraceId()).toMatch(/^[0-9a-f]{16}$/);
					return { ok: true };
				},
			});
			const result = await handler.doThing();
			expect(result).toEqual({ ok: true });
			const startLine = logs
				.map((l) => JSON.parse(l))
				.find((l) => l.message === "grpc.request.start");
			const endLine = logs.map((l) => JSON.parse(l)).find((l) => l.message === "grpc.request.end");
			expect(startLine).toMatchObject({ service: "TestService", method: "doThing" });
			expect(endLine).toMatchObject({ service: "TestService", method: "doThing" });
			expect(startLine.traceId).toBe(endLine.traceId);
		} finally {
			spy.mockRestore();
		}
	});

	it("honours an inbound x-trace-id header so traces are end-to-end", async () => {
		const logs: string[] = [];
		const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
			logs.push(String(line));
		});
		try {
			const handler = withObservability("TestService", {
				async doThing(_req: unknown, _ctx: unknown) {
					return { ok: true };
				},
			});
			const trailerStore = new Map<string, string>();
			const headerStore = new Map<string, string>([["x-trace-id", "inbound-trace-123"]]);
			await handler.doThing(undefined, {
				headers: { get: (k: string) => headerStore.get(k) },
				trailers: { set: (k: string, v: string) => trailerStore.set(k, v) },
				sendResponseHeaders: () => {},
			});
			expect(trailerStore.get("x-trace-id")).toBe("inbound-trace-123");
			const parsed = logs.map((l) => JSON.parse(l));
			expect(parsed.every((l) => l.traceId === "inbound-trace-123")).toBe(true);
		} finally {
			spy.mockRestore();
		}
	});

	it("logs errors with trace ID and rethrows", async () => {
		const errLogs: string[] = [];
		const spyErr = vi.spyOn(console, "error").mockImplementation((line: unknown) => {
			errLogs.push(String(line));
		});
		const spyOut = vi.spyOn(console, "log").mockImplementation(() => {});
		try {
			const handler = withObservability("TestService", {
				async doThing() {
					throw new Error("boom");
				},
			});
			await expect(handler.doThing()).rejects.toThrow("boom");
			const errorLine = errLogs.map((l) => JSON.parse(l)).find((l) => l.level === "error");
			expect(errorLine).toMatchObject({
				message: "grpc.request.error",
				service: "TestService",
				method: "doThing",
				error: "boom",
			});
			expect(errorLine.traceId).toMatch(/^[0-9a-f]{16}$/);
		} finally {
			spyErr.mockRestore();
			spyOut.mockRestore();
		}
	});
});
