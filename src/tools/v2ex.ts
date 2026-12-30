import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { postTo } from "../lib/endpoint.js";

// V2EX: 4 endpoints under /api/v1/v2ex/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerV2exTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/v2ex/");

  server.tool(
    "get_v2ex_trending",
    "Today's hot topics on V2EX, about 10 in one answer, with the full text, node, author and reply count. 5 credits (11 from January 31, 2027). There are no further pages, and no replies or keyword search. Content is in Chinese.",
    {},
    post("trending"),
  );

  server.tool(
    "get_v2ex_node_posts",
    "The newest topics in one V2EX node (its name for a board), about 10 in one answer, with the full text, author and reply count. 6 credits (12 from January 31, 2027). There are no further pages. Content is in Chinese.",
    {
      node: z.string().min(1).describe("Node slug as in v2ex.com/go/python, e.g. python, jobs, create, apple."),
    },
    post("node/posts"),
  );

  server.tool(
    "get_v2ex_post",
    "One V2EX topic: title, full text, node, author, reply count, and when it was posted and last edited. 1 credit. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Topic link, or its number. Example: https://www.v2ex.com/t/1266501"),
    },
    post("post"),
  );

  server.tool(
    "get_v2ex_profile",
    "A V2EX member: member number, avatar and join date. 4 credits (9 from January 31, 2027). The bio, website, GitHub, Twitter and location are filled only when the member gave them. Content is in Chinese.",
    {
      username: z.string().min(1).describe("V2EX username or profile link. Example: Livid."),
    },
    post("profile"),
  );
}
