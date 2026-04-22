import {
	AdminService,
	AuthService,
	BookmarksService,
	CommentsService,
	FeedService,
	FollowsService,
	LikesService,
	NotificationsService,
	PostsService,
	SearchService,
	UsersService,
} from "@chirp/proto";
import { Server, ServerCredentials } from "@grpc/grpc-js";
import { adaptService } from "@protobuf-ts/grpc-backend";
import { adminHandler } from "./handlers/admin.handler";
import { authHandler } from "./handlers/auth.handler";
import { bookmarksHandler } from "./handlers/bookmarks.handler";
import { commentsHandler } from "./handlers/comments.handler";
import { feedHandler } from "./handlers/feed.handler";
import { followsHandler } from "./handlers/follows.handler";
import { likesHandler } from "./handlers/likes.handler";
import { notificationsHandler } from "./handlers/notifications.handler";
import { postsHandler } from "./handlers/posts.handler";
import { searchHandler } from "./handlers/search.handler";
import { usersHandler } from "./handlers/users.handler";
import { withObservability } from "./with-observability";

export function startGrpcServer(port: number): Promise<Server> {
	const server = new Server();

	// Every handler is wrapped so that: a trace ID is generated per call,
	// propagated through the service layer via AsyncLocalStorage, and written
	// back on response headers/trailers so clients can correlate logs.
	server.addService(...adaptService(AuthService, withObservability("AuthService", authHandler)));
	server.addService(...adaptService(PostsService, withObservability("PostsService", postsHandler)));
	server.addService(
		...adaptService(CommentsService, withObservability("CommentsService", commentsHandler)),
	);
	server.addService(...adaptService(LikesService, withObservability("LikesService", likesHandler)));
	server.addService(
		...adaptService(FollowsService, withObservability("FollowsService", followsHandler)),
	);
	server.addService(...adaptService(FeedService, withObservability("FeedService", feedHandler)));
	server.addService(
		...adaptService(SearchService, withObservability("SearchService", searchHandler)),
	);
	server.addService(...adaptService(UsersService, withObservability("UsersService", usersHandler)));
	server.addService(...adaptService(AdminService, withObservability("AdminService", adminHandler)));
	server.addService(
		...adaptService(
			NotificationsService,
			withObservability("NotificationsService", notificationsHandler),
		),
	);
	server.addService(
		...adaptService(BookmarksService, withObservability("BookmarksService", bookmarksHandler)),
	);

	return new Promise((resolve, reject) => {
		server.bindAsync(`0.0.0.0:${port}`, ServerCredentials.createInsecure(), (error, boundPort) => {
			if (error) {
				console.error("Failed to bind gRPC server:", error);
				reject(error);
				return;
			}
			console.log(`   gRPC server bound to port ${boundPort}`);
			resolve(server);
		});
	});
}
