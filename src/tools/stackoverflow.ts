import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Stack Overflow: 5 endpoints under /api/v1/stackoverflow/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerStackoverflowTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/stackoverflow/");

  server.tool(
    "search_stackoverflow",
    "On Stack Overflow, questions that match a keyword, 20 a page, with score, answer count, views and tags. 3 credits (6 from January 31, 2027) per page. Works on the other Stack Exchange sites too. The full question text is in get_stackoverflow_post.",
    {
      keyword: z.string().min(1).describe("Search words. Example: python asyncio."),
      site: z.string().min(1).optional().describe("Stack Exchange site: stackoverflow (default), serverfault, superuser, askubuntu, math and others."),
      tag: z.string().min(1).optional().describe("Only questions with this tag. Several, up to 5, separated by semicolons: python;asyncio."),
      sort: z.enum(["relevance", "votes", "newest", "active"]).optional().describe("Default relevance."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "get_stackoverflow_trending",
    "On Stack Overflow, questions that are hot now, or the top voted, newest, recently active, or hot this week or month, 20 a page. 3 credits (6 from January 31, 2027) per page. Can be limited to tags. Rows have no question text: get_stackoverflow_post has it.",
    {
      site: z.string().min(1).optional().describe("Stack Exchange site: stackoverflow (default), serverfault, superuser, askubuntu, math and others."),
      tag: z.string().min(1).optional().describe("Only questions with this tag. Several, up to 5, separated by semicolons: python;asyncio."),
      sort: z.enum(["hot", "week", "month", "votes", "newest", "active"]).optional().describe("Default hot. week and month are the hot questions of that period."),
      cursor: cursor(),
    },
    post("trending"),
  );

  server.tool(
    "get_stackoverflow_post",
    "On Stack Overflow, one question with its full text, score, views, tags and the id of the accepted answer. 1 credit. Links to a single answer (/a/...) are refused.",
    {
      url: z.string().min(1).describe("Question link, or the question's number together with site. Example: https://stackoverflow.com/questions/11227809"),
      site: z.string().min(1).optional().describe("Stack Exchange site: stackoverflow (default), serverfault, superuser, askubuntu, math and others."),
    },
    post("post"),
  );

  server.tool(
    "get_stackoverflow_post_answers",
    "On Stack Overflow, the answers to a question with their full text, 20 a page, highest score first unless sort says otherwise. 9 credits (19 from January 31, 2027) per page.",
    {
      url: z.string().min(1).describe("Question link, or the question's number together with site. Example: https://stackoverflow.com/questions/11227809"),
      site: z.string().min(1).optional().describe("Stack Exchange site: stackoverflow (default), serverfault, superuser, askubuntu, math and others."),
      sort: z.enum(["votes", "newest", "active"]).optional().describe("Default votes."),
      cursor: cursor(),
    },
    post("post/answers"),
  );

  server.tool(
    "get_stackoverflow_profile",
    "On Stack Overflow, a user: reputation, gold, silver and bronze badges, location, website and when the account was created. 4 credits (9 from January 31, 2027).",
    {
      user_id: z.string().min(1).describe("User number, or a profile link. Example: 22656."),
      site: z.string().min(1).optional().describe("Stack Exchange site: stackoverflow (default), serverfault, superuser, askubuntu, math and others."),
    },
    post("profile"),
  );
}
