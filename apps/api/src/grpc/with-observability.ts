import { logger, newTraceId, runWithTrace } from "../observability";

/**
 * Minimal shape of the protobuf-ts server call context we touch. The real
 * context carries a lot more, but we only need the metadata maps, and we
 * want direct unit tests to be able to omit it entirely.
 */
interface MaybeServerCallContext {
	trailers?: { set: (key: string, value: string) => void };
	sendResponseHeaders?: (metadata: { set: (key: string, value: string) => void }) => void;
	headers?: { get: (key: string) => string[] | string | undefined };
}

const TRACE_HEADER = "x-trace-id";

function readIncomingTraceId(ctx?: MaybeServerCallContext): string | undefined {
	const raw = ctx?.headers?.get?.(TRACE_HEADER);
	if (!raw) return undefined;
	return Array.isArray(raw) ? raw[0] : raw;
}

/**
 * Wraps every method on a gRPC service implementation with:
 *   - a trace ID generated (or honoured from inbound metadata) per call,
 *   - an AsyncLocalStorage scope so every log emitted inside the handler
 *     carries the trace ID,
 *   - a structured log record at call start, success, and error,
 *   - the trace ID attached to response trailers so the client can correlate.
 *
 * It deliberately preserves the original handler's return contract — it does
 * NOT translate handler-shaped `{ success: false, error }` responses into gRPC
 * errors. Those are existing public contracts and tests depend on them. What
 * we add is purely additive: observability, no response rewrites.
 */
export function withObservability<T extends Record<string, unknown>>(
	serviceName: string,
	handler: T,
): T {
	const wrapped: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(handler)) {
		if (typeof value !== "function") {
			wrapped[key] = value;
			continue;
		}
		const original = value as (...args: unknown[]) => unknown;
		wrapped[key] = async (...args: unknown[]) => {
			const ctx = args[1] as MaybeServerCallContext | undefined;
			const traceId = readIncomingTraceId(ctx) ?? newTraceId();

			return runWithTrace({ traceId, service: serviceName, method: key }, async () => {
				// Publish trace ID to the client — headers are the common path, trailers
				// are a best-effort fallback for transports where headers already flushed.
				try {
					ctx?.sendResponseHeaders?.({ set: (k, v) => ctx?.trailers?.set(k, v) });
					ctx?.trailers?.set(TRACE_HEADER, traceId);
				} catch {
					// Never let trace propagation failure fail a real request.
				}

				const startedAt = Date.now();
				logger.info("grpc.request.start");
				try {
					const result = await original(...args);
					logger.info("grpc.request.end", { durationMs: Date.now() - startedAt });
					return result;
				} catch (err) {
					logger.error("grpc.request.error", {
						durationMs: Date.now() - startedAt,
						error: err instanceof Error ? err.message : String(err),
						errorName: err instanceof Error ? err.name : undefined,
					});
					throw err;
				}
			});
		};
	}
	return wrapped as T;
}
