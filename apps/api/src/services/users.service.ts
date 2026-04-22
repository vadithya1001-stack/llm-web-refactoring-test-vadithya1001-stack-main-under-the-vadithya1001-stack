import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "../db";

const { users, follows, posts } = schema;

export interface UpdateProfileInput {
	userId: string;
	displayName?: string;
	bio?: string;
	avatarUrl?: string;
}

/**
 * Load a user profile page.
 *
 * Originally issued four separate queries for the count fields (followers,
 * following, posts) and a fifth for the isFollowing probe. That meant every
 * profile view cost 5 round-trips. We now get all three counts in one
 * aggregated query via scalar subqueries, reducing a logged-in profile view
 * from 5 queries to 3 (user, counts, isFollowing) — or 2 when viewing one's
 * own profile.
 */
export async function getUser(username: string, requesterId?: string) {
	const user = await db
		.select({
			id: users.id,
			email: users.email,
			username: users.username,
			displayName: users.displayName,
			avatarUrl: users.avatarUrl,
			bio: users.bio,
			role: users.role,
			createdAt: users.createdAt,
		})
		.from(users)
		.where(eq(users.username, username))
		.get();

	if (!user) {
		throw new Error("User not found");
	}

	// Single aggregate query — three scalar subqueries bound to user.id.
	const countsRows = await db.all<{
		followerCount: number;
		followingCount: number;
		postCount: number;
	}>(sql`SELECT
		(SELECT count(*) FROM ${follows} WHERE ${follows.followingId} = ${user.id}) AS "followerCount",
		(SELECT count(*) FROM ${follows} WHERE ${follows.followerId} = ${user.id}) AS "followingCount",
		(SELECT count(*) FROM ${posts} WHERE ${posts.authorId} = ${user.id}) AS "postCount"`);
	const counts = countsRows[0];

	let isFollowing = false;
	if (requesterId && requesterId !== user.id) {
		const follow = await db
			.select()
			.from(follows)
			.where(and(eq(follows.followerId, requesterId), eq(follows.followingId, user.id)))
			.get();
		isFollowing = !!follow;
	}

	return {
		...user,
		followerCount: Number(counts?.followerCount ?? 0),
		followingCount: Number(counts?.followingCount ?? 0),
		postCount: Number(counts?.postCount ?? 0),
		isFollowing,
	};
}

export async function updateProfile(input: UpdateProfileInput) {
	const updateData: Record<string, string> = {};

	if (input.displayName !== undefined) {
		updateData.displayName = input.displayName;
	}

	if (input.bio !== undefined) {
		updateData.bio = input.bio;
	}

	if (input.avatarUrl !== undefined) {
		updateData.avatarUrl = input.avatarUrl;
	}

	if (Object.keys(updateData).length === 0) {
		return { success: true };
	}

	await db
		.update(users)
		.set({
			...updateData,
			updatedAt: new Date(),
		})
		.where(eq(users.id, input.userId));

	return { success: true };
}
