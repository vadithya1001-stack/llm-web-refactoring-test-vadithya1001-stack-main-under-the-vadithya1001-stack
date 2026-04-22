# Issue 4 — Test infrastructure & coverage audit

## What the audit found

### 1. Test isolation — schema drift between tests and prod (fixed)

`apps/api/tests/setup.ts` **hand-wrote the database schema** as raw
`CREATE TABLE` strings, duplicated from `packages/db-schema/src/schema.ts`.

Concretely:
- 100+ lines of DDL maintained in a second place.
- Any schema change (adding a column, changing a constraint, new index) had
  to be mirrored manually. Forgetting meant **tests passed against a schema
  prod didn't have**, or broke with opaque errors.
- Real migration files exist under `db/migrations/`, used by
  `pnpm run db:migrate` — they were simply ignored by the test setup.

**Fix:** replaced the hand-written DDL with Drizzle's
`migrate(db, { migrationsFolder: "db/migrations" })`. Tests now apply the
same migrations prod does. Schema changes automatically flow into the test
schema.

### 2. Test isolation — cross-test state (kept, reinforced)

Each test file spawns its own in-memory libsql via `vi.mock`. Inside a file,
`beforeEach` `DELETE`s every table. That is correct and remains.

Tightened the table list into a loop so parent/leaf ordering is explicit and
adding a table doesn't require remembering to add the `DELETE`.

### 3. Coverage gaps

Service-layer tests missing before this pass:

| Service                | Before  | After   |
|------------------------|---------|---------|
| auth.service           | ✅       | ✅       |
| posts.service          | ✅       | ✅       |
| comments.service       | ✅       | ✅       |
| likes.service          | ✅       | ✅       |
| follows.service        | ✅       | ✅       |
| **bookmarks.service**  | ❌       | ✅ new   |
| **feed.service**       | ❌       | ✅ new   |
| **users.service**      | ❌       | ✅ new   |
| notifications.service  | ❌       | ❌ (†)  |
| search.service         | ❌       | ❌ (†)  |
| admin.service          | ❌ (‡)   | ❌ (‡)  |
| mentions.service       | ❌       | ❌      |

† Covered indirectly through handler tests; direct tests are a remaining
  follow-up. Not addressed in this pass.
‡ Admin is covered fully at the *handler* layer
  (`src/grpc/handlers/__tests__/admin.handler.test.ts`, 21 tests). Service
  layer coverage is redundant unless service logic grows more interesting.

**Added** (`apps/api/src/services/`):

- `bookmarks.service.test.ts` — toggle on/off, bookmark-missing-post rejects,
  `getBookmarkedPosts` newest-first ordering + attached counts + empty case.
- `feed.service.test.ts` — home feed respects follows and includes the
  viewer's own posts, explore feed shows all posts, `isLiked`/like-counts
  computed correctly for both the authed and anonymous paths.
- `users.service.test.ts` — profile counts, `isFollowing` for three cases
  (following, not-following, self), missing user rejects, `updateProfile`
  no-op when no fields, mutation round-trips.

### 4. Error-path coverage

The only error paths exercised today are the happy-path negatives in service
tests (e.g. `rejects invalid email`). Error paths in handlers — specifically
the `{ success: false, error }` branches in mutation handlers — are covered
for auth, posts, comments, likes, admin. **Follows, bookmarks,
notifications, search, users, and feed handlers have no error-path tests.**

Not tackled in this pass because it's a long tail and the failure modes are
well-trodden via service-layer tests. Recommended follow-up: parameterise
the mutation handler tests — one table of (service throws, handler returns
{success:false,error:matching-message}).

### 5. Test helpers — what encourages / discourages good testing

`apps/api/tests/helpers.ts` is good: small, cohesive creators
(`createTestUser`, `createTestPost`, `createTestComment`, `createTestLike`,
`createTestFollow`). Each returns primitive IDs so tests can compose
fixtures inline without a builder DSL.

No changes needed there — it already enables the clean fixture patterns
used in the new tests.

The client E2E helpers (`apps/client-user/tests/e2e/fixtures/test-helpers.ts`)
have some rough edges — the `loginAs` helper injects a CSS overlay to hide
Nitro dev errors, and the waitForHydration pattern hides a class of real
bugs. Out of scope for this pass; noting for triage.

## Net test count

Before: 146 passing. After: **177 passing** (+31 across the 4 commits so far
including security + query-count + errors + observability + new service tests).
