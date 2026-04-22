import { describe, expect, it } from "vitest";
import { createTestPost, createTestUser } from "../../tests/helpers";
import {
	getBookmarkStatus,
	getBookmarkedPosts,
	toggleBookmark,
} from "./bookmarks.service";

describe("BookmarksService", () => {
	describe("toggleBookmark", () => {
		it("creates a bookmark for a valid post", async () => {
			const author = await createTestUser();
			const viewer = await createTestUser();
			const postId = await createTestPost(author.id);

			const result = await toggleBookmark(postId, viewer.id);
			expect(result).toEqual({ bookmarked: true });

			const status = await getBookmarkStatus(postId, viewer.id);
			expect(status.bookmarked).toBe(true);
		});

		it("toggles an existing bookmark off", async () => {
			const author = await createTestUser();
			const viewer = await createTestUser();
			const postId = await createTestPost(author.id);

			await toggleBookmark(postId, viewer.id);
			const second = await toggleBookmark(postId, viewer.id);
			expect(second).toEqual({ bookmarked: false });
		});

		it("rejects bookmarking a post that does not exist", async () => {
			const viewer = await createTestUser();
			await expect(toggleBookmark("does-not-exist", viewer.id)).rejects.toThrow(
				"Post not found",
			);
		});
	});

	describe("getBookmarkedPosts", () => {
		it("returns bookmarks newest-first with counts and isLiked attached", async () => {
			const author = await createTestUser();
			const viewer = await createTestUser();
			const p1 = await createTestPost(author.id, "first");
			const p2 = await createTestPost(author.id, "second");

			await toggleBookmark(p1, viewer.id);
			// Tiny delay so createdAt differs between bookmarks (unixepoch seconds).
			await new Promise((r) => setTimeout(r, 1100));
			await toggleBookmark(p2, viewer.id);

			const result = await getBookmarkedPosts(viewer.id, viewer.id, 10, 0);

			expect(result.length).toBe(2);
			// Newest bookmark first.
			expect(result[0].content).toBe("second");
			expect(result[1].content).toBe("first");
			// Shape parity with pre-refactor.
			for (const post of result) {
				expect(typeof post.likeCount).toBe("number");
				expect(typeof post.commentCount).toBe("number");
				expect(typeof post.isLiked).toBe("boolean");
				expect(post.author?.username).toBeDefined();
			}
		});

		it("returns an empty list for a user with no bookmarks", async () => {
			const viewer = await createTestUser();
			const result = await getBookmarkedPosts(viewer.id, viewer.id, 10, 0);
			expect(result).toEqual([]);
		});
	});
});
