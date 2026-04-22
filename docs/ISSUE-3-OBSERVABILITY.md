# Issue 3 — Error handling & observability

## Audit: how handlers used to handle errors

| Strategy | Where it appears | Problem |
|----------|------------------|---------|
| **1. Return `{ success: false, error: msg }`** | auth.* (all), posts (mutations), comments (mutations), likes (mutations), follows (toggle), bookmarks (toggle), admin (mutations), users (updateProfile) | Loses classification — everything is a string; an `ALREADY_EXISTS` is indistinguishable from a schema error. |
| **2. Rethrow raw `Error`** | feed (both), posts (reads), comments (getPostComments), admin (reads), users (getUser), auth (getCurrentUser) | Bubbles up as gRPC `UNKNOWN (2)`. Clients/ops can't tell apart 404 vs 500. |
| **3. Swallow → default value** | follows (getFollowerCount/getFollowingCount/getFollowStatus), bookmarks (getBookmarkStatus/getBookmarkedPosts) | **Dangerous.** A DB outage silently returns "0 followers" or "no bookmarks" — the service looks up, the user sees bogus data. |
| **4. Optional-token swallow** | posts/comments/feed reads | Correct pattern (anonymous fallback for public reads). Left as-is. |

And none of them had trace IDs, structured logs, or any cross-request
correlation. In production, debugging a single failing RPC meant
`grep`-ing a flat stderr for a random `Error: ...` line.

## The fix, in three parts

### 1. Error taxonomy — `apps/api/src/errors.ts`

`AppError` with a discrete `ErrorCode` enum:

```
NOT_FOUND · INVALID_ARGUMENT · UNAUTHENTICATED · PERMISSION_DENIED
ALREADY_EXISTS · FAILED_PRECONDITION · INTERNAL
```

- Constructed via static helpers: `AppError.notFound(msg)`, etc.
- `toGrpcStatus(code)` maps each to the matching
  [gRPC status code](https://grpc.io/docs/guides/status-codes/).
- `toAppError(unknown)` normalises any throwable — non-AppError instances
  become `INTERNAL`, so downstream code only deals in one currency.

Services are expected to adopt this over time. We start by migrating
`auth.service.ts`: "User not found" → `AppError.notFound`, duplicate email →
`AppError.alreadyExists`, wrong password → `AppError.unauthenticated`, banned
account → `AppError.permissionDenied`. **Messages are preserved verbatim**, so
every existing test still passes; what changed is the classification
travelling with the error.

### 2. Request-level tracing — `apps/api/src/observability.ts`

- `AsyncLocalStorage<TraceContext>` makes `traceId`, `service`, `method`, and
  `userId` visible to any code called from inside the request. No threading,
  no manual context-plumbing through every service function.
- `newTraceId()` → 16-hex random (short enough to paste, unique enough for our
  volumes).
- `runWithTrace(ctx, fn)` establishes the ALS scope.
- `getTraceId()` / `getTraceContext()` read it back.
- `logger.info/warn/error` emit **one-line structured JSON** with `ts`,
  `level`, `message`, `traceId`, `service`, `method`, `userId`, plus any extra
  fields. One line per event keeps it grep-friendly and easy to ship to a log
  aggregator unchanged.

### 3. Per-handler wrapper — `apps/api/src/grpc/with-observability.ts`

`withObservability(serviceName, handler)` is applied to every service in
`apps/api/src/grpc/server.ts` before `adaptService`. For each method it:

1. Reads an inbound `x-trace-id` from request metadata, or mints a fresh one.
   This makes end-to-end tracing work the moment upstream systems start
   propagating a header — no code change needed in handlers.
2. Establishes the ALS scope so any `logger.*` call in the service layer
   inherits the trace ID automatically.
3. Writes the trace ID back on response trailers as `x-trace-id`, so the
   client can show it in error dialogs / bug reports.
4. Logs `grpc.request.start`, `grpc.request.end { durationMs }`, and on
   failure `grpc.request.error { durationMs, error, errorName }`.
5. Rethrows so existing handler semantics are preserved — the wrapper is
   additive only, it does not rewrite response contracts.

### Why additive / not rewriting the handlers

TASK requires "must not break existing response contracts that the client
and tests depend on." The `{ success: false, error }` shape is a public
contract and its tests are precise about the message. The wrapper therefore
**does not** intercept handler-shaped failures — it relies on the handler's
own try/catch. But every rethrow path now gets classified (via AppError), and
every entry/exit gets logged with a trace ID for free.

## Tests

- **`apps/api/src/errors.test.ts`** — AppError factory codes, status-code
  mapping is complete, `toAppError` normalises non-AppError throwables.
- **`apps/api/src/observability.test.ts`**
  - trace context is undefined outside a scope and present inside,
  - ALS survives microtask boundaries,
  - `newTraceId` is uniform and unique over 1000 calls,
  - logger emits JSON that carries the trace ID,
  - `withObservability` starts a scope, runs the method inside it, honours an
    inbound `x-trace-id`, writes it onto response trailers, logs success and
    error timing lines with the trace ID, and rethrows.

## Client-side usage

The gRPC client reads the `x-trace-id` trailer from every response
(`GrpcTransport` surfaces these via the call's `trailers` promise). Any
client error UI should include that ID in the copy — it's the single token an
operator needs to find the full request record in logs.
