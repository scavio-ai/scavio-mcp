import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { postTo } from "../lib/endpoint.js";

// VK: 2 endpoints under /api/v1/vk/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerVkTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/vk/");

  server.tool(
    "get_vk_user_posts",
    "Posts on the public wall of a VK community or user, up to 20, with like, comment, repost and view counts. 4 credits (8 from January 31, 2027). A pinned post comes first, then the newest. There is no second page. Takes about a minute.",
    {
      username: z.string().min(1).describe("Short name of a community or user (fastest), club number, or vk.com link."),
    },
    post("user/posts"),
  );

  server.tool(
    "get_vk_community",
    "A public VK community: name, description, subscriber count, avatar and cover image. 1 credit (2 from January 31, 2027).",
    {
      community_id: z.string().min(1).describe("Community number, with or without club or public in front, or such a vk.com link. Example: 22822305."),
    },
    post("community"),
  );
}
