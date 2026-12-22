import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

export function registerThreadsTools(server: McpServer, getClient: () => ScavioClient) {
  const v2 = postTo(getClient, "/api/v2/threads/");

  server.tool(
    "get_threads_profile",
    "Get a Threads user's profile. 4 credits.",
    {
      username: z.string().min(1).max(60).describe("Threads handle, with or without the @."),
    },
    v2("profile"),
  );

  server.tool(
    "get_threads_user_posts",
    "List a Threads user's posts, 10 per page. 4 credits per page.",
    {
      username: z.string().min(1).max(60).describe("Threads handle, with or without the @."),
      cursor: cursor(),
    },
    v2("user/posts"),
  );

  server.tool(
    "get_threads_user_replies",
    "List replies a Threads user wrote, each after the post it answers. 4 credits per page.",
    {
      username: z.string().min(1).max(60).describe("Threads handle, with or without the @."),
      cursor: cursor(),
    },
    v2("user/replies"),
  );

  server.tool(
    "get_threads_post",
    "Get one Threads post by post_id or url. Replies are in get_threads_post_comments. 2 credits.",
    {
      post_id: z.string().min(1).optional().describe("Numeric post id, or the shortcode from the post link. Either this or url."),
      url: z.string().url().optional().describe("Threads post link, instead of post_id."),
    },
    v2("post"),
  );

  server.tool(
    "get_threads_post_comments",
    "List replies to a Threads post, including replies to replies, 10 per page. 2 credits per page.",
    {
      post_id: z.string().min(1).describe("Numeric post id, or the shortcode from the post link."),
      cursor: cursor(),
    },
    v2("post/comments"),
  );

  server.tool(
    "search_threads_users",
    "Search Threads profiles by name or handle. There is no search of posts. 2 credits.",
    {
      query: z.string().min(1).max(200).describe("Name or handle to search for."),
    },
    v2("search/users"),
  );
}
