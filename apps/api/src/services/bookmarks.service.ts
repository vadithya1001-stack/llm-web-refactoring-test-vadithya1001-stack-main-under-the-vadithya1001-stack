import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "../db";
import { getPostCountsMap } from "./post-aggregations";
import { generateId } from "./utils";

const { bookmarks, posts, users } = schema;

/**
 * Toggle bookmark for a post (create if not exists, delete if exists)
 */
export async function toggleBookmark(postId: string, userId: string) {
	// Verify post exists
	const post = await db.select().from(posts).where(eq(posts.id, postId)).get();

	if (!post) {
		throw new Error("Post not found");
	}

	// Check if already bookmarked
	const existingBookmark = await db
		.select()
		.from(bookmarks)
		.where(and(eq(bookmarks.postId, postId), eq(bookmarks.userId, userId)))
		.get();

	if (existingBookmark) {
		// Remove bookmark
		await db.delete(bookmarks).where(eq(bookmarks.id, existingBookmark.id));
		return { bookmarked: false };
	} else {
		// Add bookmark
		await db.insert(bookmarks).values({
			id: generateId(),
			postId,
			userId,
		});
		return { bookmarked: true };
	}
}

/**
 * Get bookmark status for a single post
 */
export async function getBookmarkStatus(postId: string, userId: string) {
	const bookmark = await db
		.select()
		.from(bookmarks)
		.where(and(eq(bookmarks.postId, postId), eq(bookmarks.userId, userId)))
		.get();

	return { bookmarked: !!bookmark };
}

/**
 * Get all bookmarked posts for a user with pagination.
 *
 * Refactored to avoid the original N+1: one bookmark+post+author join plus a
 * single batched counts query, regardless of page size.
 */
export async function getBookmarkedPosts(
	userId: string,
	requesterId?: string,
	limit = 20,
	offset = 0,
) {
	// Page of bookmarked post IDs, newest first.
	const bookmarkedPosts = await db
		.select({
			postId: bookmarks.postId,
			bookmarkedAt: bookmarks.createdAt,
		})
		.from(bookmarks)
		.where(eq(bookmarks.userId, userId))
		.orderBy(desc(bookmarks.createdAt))
		.limit(limit)
		.offset(offset);

	if (bookmarkedPosts.length === 0) {
		return [];
	}

	const postIds = bookmarkedPosts.map((b) => b.postId);

	// Fetch all post+author rows in one join.
	const postRows = await db
		.select({
			id: posts.id,
			content: posts.content,
			createdAt: posts.createdAt,
			updatedAt: posts.updatedAt,
			author: {
				id: users.id,
				username: users.username,
				displayName: users.displayName,
				avatarUrl: users.avatarUrl,
			},
		})
		.from(posts)
		.leftJoin(users, eq(posts.authorId, users.id))
		.where(inArray(posts.id, postIds));

	// Keyed lookup so we can rebuild bookmark-order.
	const byId = new Map(postRows.map((r) => [r.id, r]));
	const counts = await getPostCountsMap(postIds, requesterId);

	// Preserve the bookmark ordering (newest bookmark first).
	return bookmarkedPosts
		.map((b) => {
			const post = byId.get(b.postId);
			if (!post) return null;
			const c = counts.get(post.id) ?? { likeCount: 0, commentCount: 0, isLiked: false };
			return { ...post, ...c };
		})
		.filter((p): p is NonNullable<typeof p> => p !== null);
}
