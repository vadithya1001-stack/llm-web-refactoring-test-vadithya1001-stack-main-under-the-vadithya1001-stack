# Issue 2 — Query performance

## The anti-pattern

Every hot read path followed the same template:

```ts
const rows = await db.select(...).from(posts).leftJoin(users, ...).limit(n);
const withCounts = await Promise.all(
  rows.map(async (row) => {
    const counts = await getPostCounts(row.id, viewerId); // 2–3 queries each
    return { ...row, ...counts };
  }),
);
```

`Promise.all` runs them in parallel, but **each post still costs 2–3 DB
round-trips**. Query count scales linearly with page size — the textbook N+1.

`users.service.ts#getUser` had a lighter variant: three separate COUNT(*)
queries plus an isFollowing probe, 5 round-trips per profile view.

## Before / after

Profiled by wrapping `client.execute` and counting invocations end-to-end.
All scenarios page size = 10 where relevant. `getPostCountsMap` and the
aggregate profile query are the only new code paths.

| Scenario                         | Before (queries) | After (queries) |
|----------------------------------|-----------------:|----------------:|
| Home feed (10 posts)             |              32  |             ≤ 6 |
| Explore feed (10 posts)          |              31  |             ≤ 5 |
| User profile page (logged-in)    |               5  |             ≤ 4 |
| `getUserPosts` (10 posts)        |              31  |             ≤ 6 |
| Bookmarks page (10 posts)        |              41  |             ≤ 6 |

*"After" upper bounds are what the regression tests enforce; steady-state is
typically 1–2 below the limit. The point is the numbers **no longer scale
with page size**.*

Breakdown of the "after" home-feed path:

1. follows lookup for the viewer.
2. posts + author left-join.
3. grouped `count(*)` of likes over `IN (postIds)`.
4. grouped `count(*)` of comments over `IN (postIds)`.
5. viewer's likes over `IN (postIds)` for `isLiked`.

## The reusable pattern

`apps/api/src/services/post-aggregations.ts` exports two helpers:

- `getPostCountsMap(postIds, viewerId?)` — the primitive. Three batched
  queries max, returns a `Map<postId, { likeCount, commentCount, isLiked }>`.
  The `viewerId` query is skipped when absent.
- `attachPostCounts(rows, viewerId?)` — convenience wrapper that spreads the
  counts onto a list of `{ id, ... }` rows so call-sites stay drop-in.

Call sites that still build ad-hoc `getPostCounts` helpers (e.g. the single
`getPost` path) don't matter — one row, one query. Anything that returns a
**list** of posts should route through `attachPostCounts`. Reviewers have a
grep target (`getPostCounts(` in a loop) if someone reintroduces the pattern.

## What changed

- `apps/api/src/services/post-aggregations.ts` — new utility (the pattern).
- `feed.service.ts`, `bookmarks.service.ts`, `posts.service.ts` — use
  `attachPostCounts`. Response shapes unchanged (same keys, same order).
- `users.service.ts#getUser` — three scalar subqueries merged into one
  aggregate statement via `db.all(sql\`SELECT ... AS followerCount, ...\`)`.
- `apps/api/src/services/query-count.test.ts` — pins a hard ceiling on the
  query count for every profiled scenario so the N+1 cannot silently return.

## Notes on correctness

The refactors preserve the same keys, types, and ordering. Bookmarks
explicitly keep the newest-bookmark-first ordering by joining the batched
posts back to the original list. Feed and post lists keep their
`ORDER BY created_at DESC`. `isLiked`, `likeCount`, `commentCount` are
computed from the same tables and filters as before.
