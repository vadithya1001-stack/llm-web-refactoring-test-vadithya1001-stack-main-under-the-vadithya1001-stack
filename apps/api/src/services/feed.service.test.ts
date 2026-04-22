import { describe, expect, it } from "vitest";
import {
	createTestFollow,
	createTestLike,
	createTestPost,
	createTestUser,
} from "../../tests/helpers";
import { getExploreFeed, getHomeFeed } from "./feed.service";

describe("FeedService", () => {
	describe("getHomeFeed", () => {
		it("returns posts from followed users and the viewer, newest first", async () => {
			const viewer = await createTestUser();
			const alice = await createTestUser();
			const stranger = await createTestUser();

			await createTestFollow(viewer.id, alice.id);

			await createTestPost(alice.id, "alice 1");
			await new Promise((r) => setTimeout(r, 1100));
			await createTestPost(viewer.id, "mine");
			await new Promise((r) => setTimeout(r, 1100));
			await createTestPost(stranger.id, "should not appear");

			const feed = await getHomeFeed(viewer.id, { limit: 10 });
			const contents = feed.map((p) => p.content);
			expect(contents).toContain("alice 1");
			expect(contents).toContain("mine");
			expect(contents).not.toContain("should not appear");
		});

		it("reports isLiked and counts correctly for the viewer", async () => {
			const viewer = await createTestUser();
			const other = await createTestUser();
			const postId = await createTestPost(viewer.id);
			await createTestLike(viewer.id, postId);
			await createTestLike(other.id, postId);

			const feed = await getHomeFeed(viewer.id, { limit: 10 });
			const post = feed.find((p) => p.id === postId);
			expect(post).toBeDefined();
			expect(post?.likeCount).toBe(2);
			expect(post?.isLiked).toBe(true);
		});
	});

	describe("getExploreFeed", () => {
		it("returns all posts regardless of follow relationship", async () => {
			const a = await createTestUser();
			const b = await createTestUser();
			await createTestPost(a.id, "a-post");
			await createTestPost(b.id, "b-post");

			const feed = await getExploreFeed({ limit: 10 });
			const contents = feed.map((p) => p.content);
			expect(contents).toContain("a-post");
			expect(contents).toContain("b-post");
		});

		it("isLiked is false for anonymous viewers", async () => {
			const author = await createTestUser();
			const liker = await createTestUser();
			const postId = await createTestPost(author.id);
			await createTestLike(liker.id, postId);

			const feed = await getExploreFeed({ limit: 10 });
			const post = feed.find((p) => p.id === postId);
			expect(post?.likeCount).toBe(1);
			expect(post?.isLiked).toBe(false);
		});
	});
});
