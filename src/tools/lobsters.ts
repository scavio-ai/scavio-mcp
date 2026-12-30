import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Lobsters: 7 endpoints under /api/v1/lobsters/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerLobstersTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/lobsters/");

  server.tool(
    "get_lobsters_trending",
    "The hottest stories on Lobsters in the site's order, 25 a page, with the submitted link, tags, score and comment count. 1 credit per page. text is filled only on stories that have a text of their own. There is no keyword search on Lobsters.",
    {
      cursor: cursor(),
    },
    post("trending"),
  );

  server.tool(
    "get_lobsters_latest",
    "The newest stories on Lobsters, 25 a page, with the submitted link, tags, score and comment count. 1 credit per page.",
    {
      cursor: cursor(),
    },
    post("latest"),
  );

  server.tool(
    "get_lobsters_tag_posts",
    "Stories under one Lobsters tag, 25 a page. 1 credit per page. get_lobsters_tags lists every tag.",
    {
      tag: z.string().min(1).describe("Tag name from get_lobsters_tags. Example: rust."),
      cursor: cursor(),
    },
    post("tag/posts"),
  );

  server.tool(
    "get_lobsters_tags",
    "Every tag on Lobsters in one answer: name, description, category, and whether it is active, for media, or limited to privileged users. 2 credits (5 from January 31, 2027).",
    {},
    post("tags"),
  );

  server.tool(
    "get_lobsters_post",
    "One Lobsters story: title, text, submitted link, tags, score (upvotes minus downvotes), comment count, author and date. 1 credit.",
    {
      url: z.string().min(1).describe("Story link, or its short id. Example: https://lobste.rs/s/ptiq4n"),
    },
    post("post"),
  );

  server.tool(
    "get_lobsters_post_comments",
    "Every comment on a Lobsters story in one answer, in page order. 1 credit. parent_id names the comment a reply answers, and depth is its nesting level, 0 for a direct comment on the story.",
    {
      url: z.string().min(1).describe("Story link, or its short id. Example: https://lobste.rs/s/ptiq4n"),
    },
    post("post/comments"),
  );

  server.tool(
    "get_lobsters_profile",
    "A Lobsters user: name, avatar and profile link. 1 credit. The bio, join date and story count are filled only when the profile shows them.",
    {
      username: z.string().min(1).describe("Lobsters username or profile link. Example: jcs."),
    },
    post("profile"),
  );
}
