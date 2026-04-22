import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "../db";

const { likes, comments } = schema;

export interface PostCounts {
	likeCount: number;
	commentCount: number;
	isLiked: boolean;
}

/**
 * Batched post-count loader — the fix for the N+1 in feed/bookmarks/posts.
 *
 * The previous pattern ran three extra queries per post (likes count, comments
 * count, viewer-liked probe) inside a `Promise.all(result.map(async ...))`
 * loop. That meant loading a 10-post feed executed 30+ round-trips and scaled
 * linearly with page size. At any real traffic, this is the thing that takes
 * the database down.
 *
 * Use this helper any time you hand a list of post IDs back to the API. It
 * executes **at most three** grouped queries regardless of how many posts
 * you pass in, and returns a Map keyed by postId.
 */
export async function getPostCountsMap(
	postIds: string[],
	viewerId?: string,
): Promise<Map<string, PostCounts>> {
	if (postIds.length === 0) return new Map();

	// Dedupe — callers sometimes pass lists with repeats (e.g. paginated joins).
	const unique = Array.from(new Set(postIds));

	const [likeRows, commentRows, viewerLikeRows] = await Promise.all([
		db
			.select({ postId: likes.postId, c: sql<number>`count(*)`.as("c") })
			.from(likes)
			.where(inArray(likes.postId, unique))
			.groupBy(likes.postId),
		db
			.select({ postId: comments.postId, c: sql<number>`count(*)`.as("c") })
			.from(comments)
			.where(inArray(comments.postId, unique))
			.groupBy(comments.postId),
		viewerId
			? db
					.select({ postId: likes.postId })
					.from(likes)
					.where(and(eq(likes.userId, viewerId), inArray(likes.postId, unique)))
			: Promise.resolve([] as { postId: string | null }[]),
	]);

	const likeMap = new Map<string, number>();
	for (const row of likeRows) {
		if (row.postId) likeMap.set(row.postId, Number(row.c));
	}

	const commentMap = new Map<string, number>();
	for (const row of commentRows) {
		if (row.postId) commentMap.set(row.postId, Number(row.c));
	}

	const likedSet = new Set<string>();
	for (const row of viewerLikeRows) {
		if (row.postId) likedSet.add(row.postId);
	}

	const result = new Map<string, PostCounts>();
	for (const id of unique) {
		result.set(id, {
			likeCount: likeMap.get(id) ?? 0,
			commentCount: commentMap.get(id) ?? 0,
			isLiked: likedSet.has(id),
		});
	}
	return result;
}

/**
 * Convenience: attach counts directly onto a list of post rows while preserving
 * order. Shape matches the legacy per-post spread so callers stay drop-in.
 */
export async function attachPostCounts<T extends { id: string }>(
	rows: T[],
	viewerId?: string,
): Promise<(T & PostCounts)[]> {
	const counts = await getPostCountsMap(
		rows.map((r) => r.id),
		viewerId,
	);
	return rows.map((r) => ({
		...r,
		...(counts.get(r.id) ?? { likeCount: 0, commentCount: 0, isLiked: false }),
	}));
}
