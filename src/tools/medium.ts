import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Medium: 7 endpoints under /api/v1/medium/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerMediumTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/medium/");

  server.tool(
    "get_medium_profile",
    "A Medium author: name, bio, follower and following counts, avatar, and whether they are in the Partner Program. 2 credits.",
    {
      username: z.string().min(1).describe("Medium username, with or without @, or a profile link. Example: netflixtechblog."),
    },
    post("profile"),
  );

  server.tool(
    "get_medium_user_posts",
    "On Medium, an author's stories, newest first, 10 a page, with text, tags, clap and response counts and reading time. 1 credit (2 from January 31, 2027) per page. Member-only stories can be cut to the public preview. Long texts are cut at 3,000 characters here (text_clipped): get_medium_post has the whole story.",
    {
      username: z.string().min(1).describe("Medium username, with or without @, or a profile link. Example: netflixtechblog."),
      cursor: cursor(),
    },
    post("user/posts", { clip: { text: 3000 } }),
  );

  server.tool(
    "get_medium_publication",
    "A Medium publication: name, tagline, description, subscriber count, its own domain and who created it. 4 credits (9 from January 31, 2027).",
    {
      publication: z.string().min(1).describe("The publication's name in its Medium link, or the link itself. Example: netflix-techblog."),
    },
    post("publication"),
  );

  server.tool(
    "get_medium_publication_posts",
    "Stories of a Medium publication, newest first, 10 a page, with text, tags, clap and response counts and reading time. 1 credit (2 from January 31, 2027) per page. Member-only stories can be cut to the public preview. Long texts are cut at 3,000 characters here (text_clipped): get_medium_post has the whole story.",
    {
      publication: z.string().min(1).describe("The publication's name in its Medium link, or the link itself. Example: netflix-techblog."),
      cursor: cursor(),
    },
    post("publication/posts", { clip: { text: 3000 } }),
  );

  server.tool(
    "get_medium_tag_posts",
    "The latest stories under a Medium tag, 10 a page, with text, tags, clap and response counts and reading time. 1 credit (2 from January 31, 2027) per page. Stories come in every language. Long texts are cut at 3,000 characters here (text_clipped): get_medium_post has the whole story.",
    {
      tag: z.string().min(1).describe("Tag as in its Medium link. Spaces become hyphens. Find tags with search_medium_tags. Example: machine-learning."),
      cursor: cursor(),
    },
    post("tag/posts", { clip: { text: 3000 } }),
  );

  server.tool(
    "search_medium_tags",
    "Medium tags that match a keyword, 10 a page, with follower and story counts. 2 credits (5 from January 31, 2027) per page. There is no keyword search of stories.",
    {
      keyword: z.string().min(1).describe("Search words. Example: machine learning."),
      cursor: cursor(),
    },
    post("search/tags"),
  );

  server.tool(
    "get_medium_post",
    "One Medium story by link: full text, tags, clap, clapper and response counts, word count, author and publication. 2 credits. A member-only story comes with its public preview only.",
    {
      url: z.string().min(1).describe("Story link, or its id. Example: https://netflixtechblog.com/building-a-real-time-ads-entity-graph-68e747e53371"),
    },
    post("post", { dropKeys: ["paragraphs"] }),
  );
}
