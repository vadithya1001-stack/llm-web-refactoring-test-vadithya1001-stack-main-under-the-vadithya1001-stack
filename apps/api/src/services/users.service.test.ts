import { describe, expect, it } from "vitest";
import {
	createTestFollow,
	createTestPost,
	createTestUser,
} from "../../tests/helpers";
import { getUser, updateProfile } from "./users.service";

describe("UsersService", () => {
	describe("getUser", () => {
		it("returns profile with follower/following/post counts", async () => {
			const alice = await createTestUser({ username: "alice1" });
			const bob = await createTestUser();
			const charlie = await createTestUser();
			await createTestFollow(bob.id, alice.id);
			await createTestFollow(charlie.id, alice.id);
			await createTestFollow(alice.id, bob.id);
			await createTestPost(alice.id);
			await createTestPost(alice.id);

			const profile = await getUser("alice1", bob.id);
			expect(profile.username).toBe("alice1");
			expect(profile.followerCount).toBe(2);
			expect(profile.followingCount).toBe(1);
			expect(profile.postCount).toBe(2);
			expect(profile.isFollowing).toBe(true);
		});

		it("isFollowing is false when requester is not following", async () => {
			const alice = await createTestUser({ username: "alice2" });
			const bob = await createTestUser();
			const profile = await getUser("alice2", bob.id);
			expect(profile.isFollowing).toBe(false);
		});

		it("isFollowing is false when requesting own profile", async () => {
			const alice = await createTestUser({ username: "alice3" });
			const profile = await getUser("alice3", alice.id);
			expect(profile.isFollowing).toBe(false);
		});

		it("rejects missing user", async () => {
			await expect(getUser("ghost")).rejects.toThrow("User not found");
		});
	});

	describe("updateProfile", () => {
		it("no-ops when no fields are supplied", async () => {
			const user = await createTestUser();
			const result = await updateProfile({ userId: user.id });
			expect(result).toEqual({ success: true });
		});

		it("updates displayName and bio", async () => {
			const user = await createTestUser({ username: "editme" });
			await updateProfile({ userId: user.id, displayName: "New Name", bio: "new bio" });
			const profile = await getUser("editme");
			expect(profile.displayName).toBe("New Name");
			expect(profile.bio).toBe("new bio");
		});
	});
});
