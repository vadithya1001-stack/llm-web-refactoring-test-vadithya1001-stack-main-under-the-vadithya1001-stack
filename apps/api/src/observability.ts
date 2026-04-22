import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";

/**
 * Per-request context — visible anywhere in the service layer via ALS.
 * Originally there was no tracing at all, so a 500 in production surfaced as
 * a single-line stderr with no way to correlate the log back to the caller.
 */
export interface TraceContext {
	traceId: string;
	service?: string;
	method?: string;
	userId?: string;
}

const store = new AsyncLocalStorage<TraceContext>();

export function newTraceId(): string {
	// 16 hex chars — short enough to paste, long enough to be unique per-call.
	return randomBytes(8).toString("hex");
}

export function runWithTrace<T>(ctx: TraceContext, fn: () => T): T {
	return store.run(ctx, fn);
}

export function getTraceContext(): TraceContext | undefined {
	return store.getStore();
}

export function getTraceId(): string | undefined {
	return store.getStore()?.traceId;
}

type LogLevel = "info" | "warn" | "error";

/**
 * Structured JSON logger. One line per event, trace ID always included when
 * the call is inside `runWithTrace`. Tests can spy on console.* to assert on
 * emitted records without depending on a logging library.
 */
function emit(level: LogLevel, message: string, fields?: Record<string, unknown>) {
	const ctx = getTraceContext();
	const payload = {
		ts: new Date().toISOString(),
		level,
		message,
		traceId: ctx?.traceId,
		service: ctx?.service,
		method: ctx?.method,
		userId: ctx?.userId,
		...fields,
	};
	const line = JSON.stringify(payload);
	if (level === "error") console.error(line);
	else if (level === "warn") console.warn(line);
	else console.log(line);
}

export const logger = {
	info: (message: string, fields?: Record<string, unknown>) => emit("info", message, fields),
	warn: (message: string, fields?: Record<string, unknown>) => emit("warn", message, fields),
	error: (message: string, fields?: Record<string, unknown>) => emit("error", message, fields),
};
