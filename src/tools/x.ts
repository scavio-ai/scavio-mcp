import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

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
    "Get replies to a tweet, in X's own order. 1 credit per page.",
    {
      tweet_id: z.string().min(1).describe("Tweet id or tweet link."),
      cursor: cursor(),
    },
    v2("tweet/comments"),
  );

  server.tool(
    "get_tweet_retweeters",
    "Get accounts that retweeted a tweet. 1 credit per page.",
    {
      tweet_id: z.string().min(1).describe("Tweet id or tweet link."),
      cursor: cursor(),
    },
    v2("tweet/retweeters"),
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
    "List an X user's replies. The last page has no next_cursor. 1 credit per page.",
    {
      screen_name: z.string().min(1).describe("Handle without @, e.g. 'nasa'."),
      cursor: cursor(),
    },
    v2("user/replies"),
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
    "List an X user's followers. 1 credit per page.",
    {
      screen_name: z.string().min(1).describe("Handle without @, e.g. 'nasa'."),
      cursor: cursor(),
    },
    v2("user/followers"),
  );

  server.tool(
    "get_x_user_followings",
    "List accounts an X user follows. 1 credit per page.",
    {
      screen_name: z.string().min(1).describe("Handle without @, e.g. 'nasa'."),
      cursor: cursor(),
    },
    v2("user/followings"),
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
    "Find X Communities by keyword: community_id, name, member count, topic and NSFW flag. 1 credit per page.",
    {
      keyword: z.string().min(1).max(500).describe("Search words, e.g. 'crypto'."),
      cursor: cursor(),
    },
    v2("search/communities"),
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
