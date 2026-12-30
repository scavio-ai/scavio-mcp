import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Mastodon: 4 endpoints under /api/v1/mastodon/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerMastodonTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/mastodon/");

  server.tool(
    "get_mastodon_profile",
    "Looks up a Mastodon account: display name, full handle, server and profile link. 1 credit (2 from January 31, 2027). Follower counts and the bio are not included.",
    {
      username: z.string().min(1).describe("Account with its server (user@server), or a profile link. A name without a server is looked up on mastodon.social. Example: Mastodon@mastodon.social."),
    },
    post("profile"),
  );

  server.tool(
    "get_mastodon_user_posts",
    "On Mastodon, an account's posts, newest first, 20 a page, with like, reblog and reply counts. 1 credit (2 from January 31, 2027) per page. Reblogs of other accounts are marked is_reblog and carry no text or counts.",
    {
      username: z.string().min(1).describe("Account with its server (user@server), or a profile link. A name without a server is looked up on mastodon.social. Example: Mastodon@mastodon.social."),
      cursor: cursor(),
    },
    post("user/posts"),
  );

  server.tool(
    "get_mastodon_trending",
    "Posts trending on a Mastodon server now, up to 20 a page, with like, reblog and reply counts. 1 credit (2 from January 31, 2027) per page.",
    {
      instance: z.string().min(1).optional().describe("Server domain. mastodon.social when left out. Example: fosstodon.org."),
      cursor: cursor(),
    },
    post("trending"),
  );

  server.tool(
    "get_mastodon_timeline",
    "On Mastodon, the newest public posts a server sees, its own and those of other servers, 20 a page. 1 credit (2 from January 31, 2027) per page. Some servers, mastodon.social among them, keep this timeline closed and return nothing.",
    {
      instance: z.string().min(1).optional().describe("Server domain. fosstodon.org when left out."),
      cursor: cursor(),
    },
    post("timeline"),
  );
}
