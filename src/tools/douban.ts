import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Douban: 8 endpoints under /api/v1/douban/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerDoubanTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/douban/");

  server.tool(
    "search_douban",
    "Movies, series, books and albums on Douban that match a title or keyword, up to 20 a page, with rating out of 10, rating count, year and makers. 1 credit (2 from January 31, 2027) per page. English titles work. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: Harry Potter."),
      type: z.enum(["all", "movie", "book", "music"]).optional().describe("What to search. movie includes series. all when left out."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "get_douban_subject",
    "One Douban entry in full: titles, rating out of 10 and rating count, synopsis, genres, countries, release dates, comment and review counts and honors. 1 credit (3 from January 31, 2027). Movies and series add directors, cast and running time, books add authors, translators, publisher, pages, price and table of contents, albums add artists and tracks. Fields that do not apply are null or empty. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Link of a movie, series, book or album, or its number. Example: https://movie.douban.com/subject/1292052/"),
      type: z.enum(["movie", "tv", "book", "music"]).optional().describe("Only needed when url is a bare number: what the number is. movie when left out."),
    },
    post("subject"),
  );

  server.tool(
    "get_douban_subject_comments",
    "On Douban, short comments on a movie, series, book or album, most popular first, 20 a page, with the commenter's rating of 1 to 5 stars, like count and location. 3 credits (7 from January 31, 2027) per page. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Link of a movie, series, book or album, or its number. Example: https://movie.douban.com/subject/1292052/"),
      type: z.enum(["movie", "tv", "book", "music"]).optional().describe("Only needed when url is a bare number: what the number is. movie when left out."),
      cursor: cursor(),
    },
    post("subject/comments"),
  );

  server.tool(
    "get_douban_chart",
    "An official Douban chart or list in order, 20 a page: the Top 250 movies, movies in theaters, popular movies and series, bestselling and new books, popular albums. 6 credits (12 from January 31, 2027) per page. Content is in Chinese.",
    {
      chart: z.enum(["movie_top250", "movie_showing", "movie_hot_gaia", "tv_hot", "book_bestseller", "book_nonfiction", "music_single"]).describe("movie_top250 (Top 250 movies), movie_showing (in theaters), movie_hot_gaia (popular movies), tv_hot (popular series), book_bestseller (bestselling books), book_nonfiction (new nonfiction), music_single (popular music)."),
      cursor: cursor(),
    },
    post("chart"),
  );

  server.tool(
    "get_douban_person",
    "An actor, director or other film person on Douban: names, photo, short bio, gender, birth date and place, and follower count, as Douban writes them. 3 credits (6 from January 31, 2027). Content is in Chinese.",
    {
      url: z.string().min(1).describe("Celebrity link, or its number. Personage links do not work. Example: https://movie.douban.com/celebrity/1054521/"),
    },
    post("person"),
  );

  server.tool(
    "get_douban_profile",
    "A Douban user's public profile: name, bio, location, follower and following counts, how many books, movies and albums they have marked, post and review counts, and when they joined. 4 credits (9 from January 31, 2027). Content is in Chinese.",
    {
      username: z.string().min(1).describe("Username or user number, or a profile link. Example: ahbei."),
    },
    post("profile"),
  );

  server.tool(
    "get_douban_group",
    "A Douban group: name, description, tags, member and post counts, and when it was created. 1 credit. Content is in Chinese.",
    {
      group_id: z.string().min(1).describe("Group number, or its link. Example: 39338."),
    },
    post("group"),
  );

  server.tool(
    "get_douban_group_topic",
    "A topic in a Douban group with its full text, group, author and up to 100 replies. 1 credit (2 from January 31, 2027). Content is in Chinese.",
    {
      url: z.string().min(1).describe("Topic link, or its number. Example: https://www.douban.com/group/topic/509125930/"),
    },
    post("group/topic"),
  );
}
