import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { postTo } from "../lib/endpoint.js";

// Gab: 4 endpoints under /api/v1/gab/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerGabTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/gab/");

  server.tool(
    "get_gab_profile",
    "A Gab account: name, bio, avatar, follower, following and post counts, and when it joined. 1 credit (2 from January 31, 2027). For some accounts Gab shows only the name, bio and avatar; the other fields are then null.",
    {
      username: z.string().min(1).describe("Gab username, with or without @, or a profile link. Example: gab."),
    },
    post("profile"),
  );

  server.tool(
    "get_gab_user_posts",
    "On Gab, an account's latest posts, usually 8, with like, repost and reply counts. 1 credit (2 from January 31, 2027). Older posts are not available.",
    {
      username: z.string().min(1).describe("Gab username, with or without @, or a profile link. Example: gab."),
    },
    post("user/posts"),
  );

  server.tool(
    "get_gab_post",
    "One Gab post: text, media, author, and like, repost and reply counts. 1 credit (2 from January 31, 2027).",
    {
      url: z.string().min(1).describe("Link of a Gab post. Example: https://gab.com/gab/posts/117649313363174874"),
    },
    post("post"),
  );

  server.tool(
    "get_gab_post_comments",
    "Replies to a Gab post, up to 20, with their like, repost and reply counts. 1 credit (2 from January 31, 2027).",
    {
      url: z.string().min(1).describe("Link of a Gab post. Example: https://gab.com/gab/posts/117649313363174874"),
    },
    post("post/comments"),
  );
}
