import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// NodeSeek: 5 endpoints under /api/v1/nodeseek/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerNodeseekTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/nodeseek/");

  server.tool(
    "get_nodeseek_latest",
    "The newest posts across NodeSeek, a Chinese forum about servers and hosting, 20 a page and up to 100 in total, with title, excerpt, category, author and date. 1 credit per page. Content is in Chinese.",
    {
      cursor: cursor(),
    },
    post("latest"),
  );

  server.tool(
    "get_nodeseek_category_posts",
    "Posts in one NodeSeek category in the site's order, about 100 a page, pinned posts first. 1 credit per page. NodeSeek lists only title, author and category here: excerpt and created_at are usually null, and get_nodeseek_post has the full text and date. Pages can overlap by a few posts, so remove duplicates by id. Content is in Chinese.",
    {
      category: z.string().min(1).describe("Category slug as in nodeseek.com/categories/trade, e.g. trade, daily, info."),
      cursor: cursor(),
    },
    post("category/posts"),
  );

  server.tool(
    "get_nodeseek_post",
    "One NodeSeek post: title, full text, category, author, date, and view and like counts. 1 credit. comment_count is filled only when all replies fit on one page. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Post link, or its number. Example: https://www.nodeseek.com/post-1148004-1"),
    },
    post("post"),
  );

  server.tool(
    "get_nodeseek_post_comments",
    "Replies to a NodeSeek post in floor order, up to 10 a page, with the text, like count and author. 1 credit per page. The opening post is not among them. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Post link, or its number. Example: https://www.nodeseek.com/post-1148004-1"),
      cursor: cursor(),
    },
    post("post/comments"),
  );

  server.tool(
    "get_nodeseek_profile",
    "A NodeSeek user by number: name, bio, level, coin and stardust balances, post, comment, follower and following counts, roles and join date. 4 credits (9 from January 31, 2027). Content is in Chinese.",
    {
      user_id: z.string().min(1).describe("User number (author.user_id of a post or comment), or a user page link. Example: 1."),
    },
    post("profile"),
  );
}
