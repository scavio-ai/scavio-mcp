import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror the API's own request schemas for /api/v1/pinterest/*: 6 endpoints. No zod `.default()`: the MCP SDK
// would post it on every call.

export function registerPinterestTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/pinterest/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_pinterest_board",
    "A board's metadata plus a page of its pins, cursor-paginated. Accepts a board URL, a username/slug pair, or a numeric board id (metadata is only available for the first two forms). 1 credit.",
    {
      board: z.string().min(1).max(2048)
        .describe("Board URL, a username/slug pair like pinterest/spice-up-your-dinner-plans, or a numeric board id. With a bare id the board metadata cannot be fetched, so the response's board field is null."),
      cursor: z.string().min(1).optional()
        .describe("Opaque pagination cursor from a previous response. Omit for the first page; when the response's cursor is null the feed is exhausted."),
      page_size: z.number().int().min(1).max(50).optional()
        .describe("Pins per page, 1-50. Default 25."),
    },
    post("board"),
  );

  server.tool(
    "get_pinterest_pin",
    "Full details for one pin: save/share/comment counts, reactions, destination-page metadata, video URL, dominant color, board, pinner and original pinner. Accepts a pin URL, a bare pin id, or a pin.it share link. 1 credit.",
    {
      pin: z.string().min(1).max(2048)
        .describe("Pin URL on any Pinterest domain, a bare numeric pin id, or a pin.it share link."),
    },
    post("pin"),
  );

  server.tool(
    "get_pinterest_profile",
    "A user's public profile: bio, website, follower/following counts, pin and board counts, merchant and partner flags, account creation date. 1 credit.",
    {
      username: z.string().min(1).max(500)
        .describe("Pinterest username (optionally with a leading @) or a profile URL like https://www.pinterest.com/pinterest/."),
    },
    post("profile"),
  );

  server.tool(
    "search_pinterest",
    "Search Pinterest pins by keyword: title, description, image renditions, external destination link, video URL for video pins, board and pinner. Cursor-paginated; feed the response's cursor back to get the next page. 1 credit.",
    {
      query: z.string().min(1).max(500),
      cursor: z.string().min(1).optional()
        .describe("Opaque pagination cursor from a previous response. Omit for the first page; when the response's cursor is null the feed is exhausted."),
    },
    post("search"),
  );

  server.tool(
    "get_pinterest_url_stats",
    "How many times external URLs have been saved to Pinterest, up to 10 URLs per call. 1 credit for 1-5 URLs, 2 credits for 6-10. Counts come from Pinterest's own save-count widget and can be 0 or stale for some domains.",
    {
      urls: z.array(z.string().min(1).max(2048)).min(1).max(10)
        .describe("1-10 absolute http(s) URLs. Matching is exact-string on Pinterest's side (scheme, trailing slash and query variants count separately), and counts can be 0 or stale for some domains."),
    },
    post("url-stats"),
  );

  server.tool(
    "get_pinterest_user_boards",
    "All public boards of a user: name, URL and slug, description, pin/follower/section counts, cover image and owner. 1 credit.",
    {
      username: z.string().min(1).max(500)
        .describe("Pinterest username (optionally with a leading @) or a profile URL like https://www.pinterest.com/pinterest/."),
      cursor: z.string().min(1).optional()
        .describe("Opaque pagination cursor from a previous response. Omit for the first page; when the response's cursor is null the feed is exhausted."),
    },
    post("user/boards"),
  );
}
