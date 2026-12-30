import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Discourse: 3 endpoints under /api/v1/discourse/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerDiscourseTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/discourse/");

  server.tool(
    "get_discourse_latest",
    "On Discourse, the topics with the latest activity on the Hugging Face, PyTorch, OpenAI or Cursor forum, 30 a page, with view, reply and like counts. 7 credits (14 from January 31, 2027) per page. Only these four forums are served.",
    {
      forum: z.enum(["huggingface", "pytorch", "openai", "cursor"]).optional().describe("Forum: huggingface (default), pytorch, openai or cursor."),
      cursor: cursor(),
    },
    post("latest"),
  );

  server.tool(
    "search_discourse",
    "On Discourse, posts and replies that match a keyword on one of the four forums, 50 a page, with the matching excerpt and the topic each belongs to. 6 credits (13 from January 31, 2027) per page.",
    {
      keyword: z.string().min(1).describe("Search words. Example: qwen."),
      forum: z.enum(["huggingface", "pytorch", "openai", "cursor"]).optional().describe("Forum: huggingface (default), pytorch, openai or cursor."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "get_discourse_topic",
    "On Discourse, a topic with its view, reply and like counts and its first posts in full text, up to 20. 3 credits (5 from January 31, 2027). Post 1 is the opening post. Later posts are not in this answer, but search_discourse finds them.",
    {
      url: z.string().min(1).describe("Topic link, or the topic's number together with forum. Example: https://discuss.huggingface.co/t/some-topic/193250"),
      forum: z.enum(["huggingface", "pytorch", "openai", "cursor"]).optional().describe("Forum: huggingface (default), pytorch, openai or cursor."),
    },
    post("topic"),
  );
}
