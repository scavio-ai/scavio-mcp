import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Tumblr: 3 endpoints under /api/v1/tumblr/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerTumblrTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/tumblr/");

  server.tool(
    "get_tumblr_profile",
    "A Tumblr blog: name, description, link and the time of its latest post. 1 credit (2 from January 31, 2027). Tumblr does not publish follower counts. There is no keyword search.",
    {
      username: z.string().min(1).describe("Blog name, or a blog link such as https://nasa.tumblr.com."),
    },
    post("profile"),
  );

  server.tool(
    "get_tumblr_user_posts",
    "On Tumblr, a blog's posts, newest first, up to 20 a page, with full text, tags, type and note count. 9 credits (19 from January 31, 2027) per page. Notes are likes, reblogs and replies together. Posts carry no media links.",
    {
      username: z.string().min(1).describe("Blog name, or a blog link such as https://nasa.tumblr.com."),
      post_type: z.enum(["text", "photo", "video", "quote", "link", "audio"]).optional().describe("Only posts of this type; a page then holds fewer posts. All types when left out."),
      cursor: cursor(),
    },
    post("user/posts"),
  );

  server.tool(
    "get_tumblr_tag_posts",
    "On Tumblr, public posts that carry a tag, newest first, up to 20 a page, with full text, tags, type and note count. 9 credits (19 from January 31, 2027) per page. Notes are likes, reblogs and replies together. Posts carry no media links.",
    {
      tag: z.string().min(1).describe("Tag, with or without #. Example: nasa."),
      post_type: z.enum(["text", "photo", "video", "quote", "link", "audio"]).optional().describe("Only posts of this type; a page then holds fewer posts. All types when left out."),
      cursor: cursor(),
    },
    post("tag"),
  );
}
