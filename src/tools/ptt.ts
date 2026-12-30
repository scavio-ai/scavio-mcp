import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// PTT: 6 endpoints under /api/v1/ptt/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerPttTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/ptt/");

  server.tool(
    "get_ptt_board_posts",
    "Posts on one board of PTT, Taiwan's largest bulletin board, newest first, about 20 a page. 9 credits (19 from January 31, 2027) per page. The first page also carries the pinned posts. score is pushes minus boos as the board shows it, so it stops at 100. Content is in Chinese.",
    {
      board: z.string().min(1).describe("English board name (any case) or a board link. Example: Stock."),
      cursor: cursor(),
    },
    post("board/posts"),
  );

  server.tool(
    "search_ptt",
    "Posts on one PTT board whose title matches a keyword, newest first, 20 a page. 9 credits (19 from January 31, 2027) per page. PTT has no search across boards. score is pushes minus boos as the board shows it, so it stops at 100. Content is in Chinese.",
    {
      board: z.string().min(1).describe("English board name (any case) or a board link. Example: Stock."),
      keyword: z.string().min(1).describe("Words in the title. PTT's own operators work too: author:<username>, recommend:50 (at least 50 pushes), thread:<title>. Example: NVIDIA."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "get_ptt_post",
    "One PTT post with its full text, links, images and every comment in one answer, plus its push, boo and neutral (arrow) counts. 1 credit. posted_at_local of a comment is month, day and time in Taiwan: PTT shows no year. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Post link, as in the url of a listed post. Example: https://www.ptt.cc/bbs/Stock/M.1797928322.A.714.html"),
    },
    post("post"),
  );

  server.tool(
    "get_ptt_post_comments",
    "Comments on a PTT post in floor order, 50 a page, optionally only pushes, boos or arrows, or only one user's. 1 credit per page. total_count is the number that match. get_ptt_post returns all comments at once. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Post link, as in the url of a listed post. Example: https://www.ptt.cc/bbs/Stock/M.1797928322.A.714.html"),
      sentiment: z.enum(["all", "push", "boo", "arrow"]).optional().describe("push = upvote, boo = downvote, arrow = neutral. Default all."),
      username: z.string().min(1).optional().describe("Only this user's comments."),
      cursor: cursor(),
    },
    post("post/comments"),
  );

  server.tool(
    "get_ptt_trending_boards",
    "PTT's busiest boards right now, up to 128 in one answer, by the number of people online. 2 credits (5 from January 31, 2027). A board's name is what the other PTT tools take as board. Content is in Chinese.",
    {
      keyword: z.string().min(1).optional().describe("Only hot boards whose name or title contains this. Example: baseball."),
    },
    post("boards/trending"),
  );

  server.tool(
    "get_ptt_board_directory",
    "One level of PTT's board directory. 2 credits (5 from January 31, 2027). Without folder_id it is the top level. Send the id of a folder as folder_id to open it; a row of type board is a board whose name the other PTT tools take. Content is in Chinese.",
    {
      folder_id: z.string().min(1).optional().describe("id of a row of type folder. Example: 2870."),
    },
    post("boards/directory"),
  );
}
