import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

export function registerXTools(server: McpServer, getClient: () => ScavioClient) {
  const v2 = postTo(getClient, "/api/v2/x/");

  server.tool(
    "search_x",
    "Search X tweets and people. 1 credit per page.",
    {
      search: z.string().min(1).max(500).describe("Search words."),
      search_type: z.enum(["Top", "Latest", "People", "Photos", "Videos"]).optional().describe("Top (default), Latest, People, Photos or Videos."),
      cursor: cursor(),
    },
    v2("search"),
  );

  server.tool(
    "get_tweet",
    "Get one tweet in full. 1 credit.",
    {
      tweet_id: z.string().min(1).describe("Tweet id or tweet link."),
    },
    v2("tweet"),
  );

  server.tool(
    "get_tweet_comments",
    `Get replies to a tweet. Paginate with next_cursor/has_more. 1 credit.`,
    {
      tweet_id: z.string().min(1)
        .describe("Tweet ID."),
      rank: z.enum(["top", "latest"]).optional()
        .describe("'top' (default) or 'latest'."),
      cursor: z.string().optional()
        .describe("next_cursor from previous response."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/x/tweet/comments", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_tweet_retweeters",
    `Get users who retweeted a tweet. Paginate with next_cursor/has_more. 1 credit.`,
    {
      tweet_id: z.string().min(1)
        .describe("Tweet ID."),
      cursor: z.string().optional()
        .describe("next_cursor from previous response."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/x/tweet/retweeters", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_x_user",
    "Get an X user's profile. 1 credit.",
    {
      screen_name: z.string().min(1).describe("Handle without @, e.g. 'nasa'."),
    },
    v2("user"),
  );

  server.tool(
    "get_x_user_tweets",
    "List an X user's tweets, with the pinned tweet on its own. The last page has no next_cursor. 1 credit per page.",
    {
      screen_name: z.string().min(1).describe("Handle without @, e.g. 'nasa'."),
      cursor: cursor(),
    },
    v2("user/tweets"),
  );

  server.tool(
    "get_x_user_replies",
    `List an X user's tweets and replies. No has_more; stop when next_cursor absent or timeline empty. 1 credit.`,
    {
      screen_name: z.string().min(1)
        .describe("Handle without @."),
      cursor: z.string().optional()
        .describe("next_cursor from previous response."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/x/user/replies", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_x_user_media",
    "List an X user's tweets with media. The last page has no next_cursor. 1 credit per page.",
    {
      screen_name: z.string().min(1).describe("Handle without @, e.g. 'nasa'."),
      cursor: cursor(),
    },
    v2("user/media"),
  );

  server.tool(
    "get_x_user_followers",
    `List an X user's followers. Paginate with next_cursor/has_more. 1 credit.`,
    {
      screen_name: z.string().min(1)
        .describe("Handle without @."),
      cursor: z.string().optional()
        .describe("next_cursor from previous response."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/x/user/followers", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_x_user_followings",
    `List accounts an X user follows (data.following). Paginate with next_cursor/has_more. 1 credit.`,
    {
      screen_name: z.string().min(1)
        .describe("Handle without @."),
      cursor: z.string().optional()
        .describe("next_cursor from previous response."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/x/user/followings", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_x_trending",
    "Get trending topics on X for a country, in rank order. 1 credit.",
    {
      country: z.string().min(1).optional().describe("Country name, e.g. 'UnitedKingdom' or 'Japan' (default UnitedStates), Worldwide, or a two-letter code."),
    },
    v2("trending"),
  );

  const communityId = () => z.string().regex(/^\d{1,25}$/, "must be a numeric community id")
    .describe("Numeric X Community id (community_id from search_x_communities), e.g. '1508567430188126209'.");

  server.tool(
    "search_x_communities",
    `Find X Communities by keyword (data.communities): community_id, name, member count, primary topic, NSFW flag. Paginate with next_cursor/has_more. 1 credit.`,
    {
      keyword: z.string().min(1).max(500)
        .describe("Search query, e.g. 'crypto'."),
      cursor: z.string().optional()
        .describe("next_cursor from previous response."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/x/search/communities", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_x_community",
    "Get an X Community: name, description, creation date, member count, topic, NSFW flag and rules. 1 credit.",
    {
      community_id: communityId(),
    },
    v2("community"),
  );

  server.tool(
    "get_x_community_tweets",
    "List posts in an X Community, newest first, with text, author and engagement counts. 1 credit per page.",
    {
      community_id: communityId(),
      cursor: cursor(),
    },
    v2("community/tweets"),
  );
}
