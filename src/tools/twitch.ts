import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror the API's own request schemas for /api/v1/twitch/*: 4 endpoints. No zod `.default()`: the MCP SDK
// would post it on every call.

export function registerTwitchTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/twitch/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_twitch_clip",
    "A single clip's metadata and directly-downloadable MP4 qualities. 1 credit.",
    {
      clip: z.string().min(1).max(300)
        .describe("Clip slug or clip URL (clips.twitch.tv/<slug> or twitch.tv/<channel>/clip/<slug>)"),
    },
    post("clip"),
  );

  server.tool(
    "get_twitch_profile",
    "A Twitch channel's profile, follower count, live status and current stream. 1 credit.",
    {
      handle: z.string().min(1).max(200)
        .describe("Twitch username, @handle, or a twitch.tv/<user> URL"),
    },
    post("profile"),
  );

  server.tool(
    "get_twitch_user_schedule",
    "A channel's stream schedule segments (null when the channel has none). 1 credit.",
    {
      handle: z.string().min(1).max(200)
        .describe("Twitch username, @handle, or a twitch.tv/<user> URL"),
    },
    post("user/schedule"),
  );

  server.tool(
    "get_twitch_user_videos",
    "A channel's VODs / highlights / uploads, paginated and sortable. 1 credit.",
    {
      handle: z.string().min(1).max(200)
        .describe("Twitch username, @handle, or a twitch.tv/<user> URL"),
      type: z.enum(["ARCHIVE", "HIGHLIGHT", "UPLOAD", "PAST_PREMIERE"]).optional()
        .describe("Video type. Default ARCHIVE (past broadcasts)."),
      sort_by: z.enum(["TIME", "VIEWS"]).optional()
        .describe("TIME (newest first, default) or VIEWS."),
      first: z.number().int().min(1).max(100).optional()
        .describe("Videos per page, 1-100. Default 30."),
      cursor: z.string().optional()
        .describe("Pagination cursor from a previous response's `cursor`. Note: Twitch does not serve video pagination past the first page; prefer a larger `first` (up to 100)."),
    },
    post("user/videos"),
  );
}
