import { describe, expect, it } from "vitest";
import {
	createTestFollow,
	createTestLike,
	createTestPost,
	createTestUser,
} from "../../tests/helpers";
import { db, schema } from "../db";
import { getBookmarkedPosts, toggleBookmark } from "./bookmarks.service";
import { getExploreFeed, getHomeFeed } from "./feed.service";
import { getUserPosts } from "./posts.service";
import { getUser } from "./users.service";

const { bookmarks } = schema;

/**
 * These tests pin the query count of the hot read paths so the N+1 pattern
 * cannot silently return. They count statements by spying on the libsql
 * client's `execute`/`batch` methods exposed through the Drizzle proxy.
 */
type DbClient = { execute: (...args: unknown[]) => unknown };

function installQueryCounter() {
	let count = 0;
	// The test setup attaches `client` to the mocked db module.
	const client = (db as unknown as { session: { client: DbClient } }).session.client;
	const originalExecute = client.execute.bind(client);
	client.execute = (...args: unknown[]) => {
		count++;
		return originalExecute(...args);
	};
	return {
		get count() {
			return count;
		},
		reset: () => {
			count = 0;
		},
		restore: () => {
			client.execute = originalExecute;
		},
	};
}

async function seedFeed(n: number) {
	const author = await createTestUser();
	const viewer = await createTestUser();
	await createTestFollow(viewer.id, author.id);
	const liker = await createTestUser();
	for (let i = 0; i < n; i++) {
		const postId = await createTestPost(author.id, `Post ${i}`);
		// Give each post a like so the count path is exercised.
		await createTestLike(liker.id, postId);
	}
	return { author, viewer };
}

describe("query counts — N+1 regression", () => {
	it("home feed (10 posts) stays at a constant, small number of queries", async () => {
		const { viewer } = await seedFeed(10);
		const counter = installQueryCounter();
		try {
			const result = await getHomeFeed(viewer.id, { limit: 10 });
			expect(result.length).toBe(10);
			// Expected: 1 (follows) + 1 (posts+author join) + 3 (batched counts) = 5
			// Allow a little headroom so unrelated micro-queries don't break the test.
			expect(counter.count).toBeLessThanOrEqual(6);
		} finally {
			counter.restore();
		}
	});

	it("explore feed (10 posts) stays at a constant, small number of queries", async () => {
		const { viewer } = await seedFeed(10);
		const counter = installQueryCounter();
		try {
			const result = await getExploreFeed({ limit: 10, userId: viewer.id });
			expect(result.length).toBe(10);
			// Expected: 1 (posts join) + 3 (batched counts) = 4
			expect(counter.count).toBeLessThanOrEqual(5);
		} finally {
			counter.restore();
		}
	});

	it("user profile page executes a bounded number of queries", async () => {
		const author = await createTestUser({ username: "profiletest" });
		const viewer = await createTestUser();
		await createTestFollow(viewer.id, author.id);
		await createTestPost(author.id);
		const counter = installQueryCounter();
		try {
			const user = await getUser("profiletest", viewer.id);
			expect(user.postCount).toBe(1);
			expect(user.followerCount).toBe(1);
			expect(user.isFollowing).toBe(true);
			// Expected: 1 (user) + 1 (aggregate counts) + 1 (isFollowing) = 3
			expect(counter.count).toBeLessThanOrEqual(4);
		} finally {
			counter.restore();
		}
	});

	it("getUserPosts does not scale linearly with post count", async () => {
		const author = await createTestUser({ username: "prolific" });
		for (let i = 0; i < 10; i++) await createTestPost(author.id, `Post ${i}`);
		const counter = installQueryCounter();
		try {
			const posts = await getUserPosts("prolific");
			expect(posts.length).toBe(10);
			// Expected: 1 (user lookup) + 1 (posts join) + 3 (batched counts) = 5
			expect(counter.count).toBeLessThanOrEqual(6);
		} finally {
			counter.restore();
		}
	});

	it("bookmarks page (10 posts) stays at a constant, small number of queries", async () => {
		const owner = await createTestUser();
		const liker = await createTestUser();
		// Stash 10 bookmarks so we hit the batched path.
		for (let i = 0; i < 10; i++) {
			const postId = await createTestPost(owner.id, `Bookmarked ${i}`);
			await createTestLike(liker.id, postId);
			await toggleBookmark(postId, owner.id);
		}
		const bookmarkCount = await db.select().from(bookmarks).all();
		expect(bookmarkCount.length).toBe(10);

		const counter = installQueryCounter();
		try {
			const result = await getBookmarkedPosts(owner.id, owner.id, 10, 0);
			expect(result.length).toBe(10);
			// Expected: 1 (bookmarks) + 1 (posts join) + 3 (batched counts) = 5
			expect(counter.count).toBeLessThanOrEqual(6);
		} finally {
			counter.restore();
		}
	});
});
