import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Bluesky: 6 endpoints under /api/v1/bluesky/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerBlueskyTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/bluesky/");

  server.tool(
    "get_bluesky_profile",
    "A Bluesky account: name, bio, avatar, banner, follower, following and post counts, and when it joined. 1 credit (2 from January 31, 2027).",
    {
      username: z.string().min(1).describe("Full Bluesky handle, with or without @, or a profile link. Example: bsky.app."),
    },
    post("profile"),
  );

  server.tool(
    "get_bluesky_user_posts",
    "On Bluesky, an account's posts and reposts, newest first, 20 a page, with like, repost, reply, quote and bookmark counts. 1 credit (2 from January 31, 2027) per page.",
    {
      username: z.string().min(1).describe("Full Bluesky handle, with or without @, or a profile link. Example: bsky.app."),
      cursor: cursor(),
    },
    post("user/posts"),
  );

  server.tool(
    "get_bluesky_user_followers",
    "On Bluesky, accounts that follow an account, 30 a page. 1 credit (2 from January 31, 2027) per page.",
    {
      username: z.string().min(1).describe("Full Bluesky handle, with or without @, or a profile link. Example: bsky.app."),
      cursor: cursor(),
    },
    post("user/followers"),
  );

  server.tool(
    "get_bluesky_user_following",
    "On Bluesky, accounts an account follows, 30 a page. 1 credit (2 from January 31, 2027) per page.",
    {
      username: z.string().min(1).describe("Full Bluesky handle, with or without @, or a profile link. Example: bsky.app."),
      cursor: cursor(),
    },
    post("user/following"),
  );

  server.tool(
    "search_bluesky_users",
    "On Bluesky, accounts that match a keyword, 20 a page. 1 credit (2 from January 31, 2027) per page. There is no keyword search of posts.",
    {
      keyword: z.string().min(1).describe("Search words. Example: nasa."),
      cursor: cursor(),
    },
    post("search/users"),
  );

  server.tool(
    "get_bluesky_post_thread",
    "On Bluesky, a post and its replies. 1 credit (3 from January 31, 2027). Each reply carries its depth and the post it answers.",
    {
      url: z.string().min(1).describe("Post link, or the id (at://...) of a post from get_bluesky_user_posts. Example: https://bsky.app/profile/bsky.app/post/3n4xmoj7k2c26"),
    },
    post("post/thread"),
  );
}
