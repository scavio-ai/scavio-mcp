import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Zhihu: 27 endpoints under /api/v1/zhihu/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerZhihuTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/zhihu/");

  server.tool(
    "search_zhihu",
    "Zhihu answers and articles that match a keyword, up to 20 a page, with like, comment and collect counts and the author. 1 credit per page. Filter by answers or articles and sort by relevance, newest or most liked. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: Python."),
      content_type: z.enum(["all", "answer", "article"]).optional().describe("Kind of content. Default all."),
      sort: z.enum(["relevance", "newest", "most_liked"]).optional().describe("Order of the results. Default relevance."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "search_zhihu_users",
    "Zhihu accounts that match a name or keyword, 20 a page, with bio, follower, answer and article counts and likes received. 1 credit per page. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: Huawei."),
      cursor: cursor(),
    },
    post("search/users"),
  );

  server.tool(
    "search_zhihu_columns",
    "Zhihu columns (blogs run by one author) that match a keyword, 20 a page, with follower, like and article counts. 1 credit per page. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: Python."),
      cursor: cursor(),
    },
    post("search/columns"),
  );

  server.tool(
    "search_zhihu_topics",
    "Up to 20 Zhihu topics that match a keyword, with follower, question and visit counts. 1 credit. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: Python."),
    },
    post("search/topics"),
  );

  server.tool(
    "search_zhihu_papers",
    "Chinese journal papers listed on Zhihu that match a keyword, with abstract, authors, keywords, journal, year, volume and issue. 1 credit per page. The number per page varies. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: Python."),
      cursor: cursor(),
    },
    post("search/papers"),
  );

  server.tool(
    "search_zhihu_ebooks",
    "Ebooks on Zhihu, and chapters inside them, that match a keyword, about 20 a page, with an extract. 1 credit per page. type is publication for a whole book and publication_chapter for a chapter. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: Python."),
      cursor: cursor(),
    },
    post("search/ebooks"),
  );

  server.tool(
    "search_zhihu_premium",
    "Zhihu's paid stories and columns that match a keyword, 20 a page: title, opening lines, the series it belongs to, likes and comments. 1 credit per page. The paid text itself is not included. Chinese keywords work best. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words."),
      cursor: cursor(),
    },
    post("search/premium"),
  );

  server.tool(
    "get_zhihu_search_suggestions",
    "Up to 10 searches Zhihu suggests while a keyword is typed, in Zhihu's order. 1 credit. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: Python."),
    },
    post("search/suggestions"),
  );

  server.tool(
    "get_zhihu_trending_searches",
    "About 30 searches Zhihu rotates in its search box now, in Zhihu's order, with its hot or new label. 1 credit. Content is in Chinese.",
    {},
    post("search/trending"),
  );

  server.tool(
    "get_zhihu_discover_searches",
    "About 12 searches from the discover box of Zhihu's search page, in Zhihu's order, with its hot or new label. 1 credit. Content is in Chinese.",
    {},
    post("search/discover"),
  );

  server.tool(
    "get_zhihu_trending",
    "The 30 questions on Zhihu's hot list now, in rank order, with the heat score Zhihu shows and answer and follower counts. 1 credit. Content is in Chinese.",
    {},
    post("trending"),
  );

  server.tool(
    "get_zhihu_profile",
    "A Zhihu account: name, bio, avatar, follower, answer and article counts and likes received. 1 credit. Content is in Chinese.",
    {
      username: z.string().min(1).describe("Zhihu username: the last part of a profile link, or the link itself. Not the display name: find the username with search_zhihu_users. Example: hua-wei-62-16."),
    },
    post("profile"),
  );

  server.tool(
    "get_zhihu_user_answers",
    "Answers a Zhihu account has written, newest first, 20 a page, with the question title, full text and like and comment counts. 1 credit per page. Content is in Chinese.",
    {
      username: z.string().min(1).describe("Zhihu username: the last part of a profile link, or the link itself. Not the display name: find the username with search_zhihu_users. Example: hua-wei-62-16."),
      cursor: cursor(),
    },
    post("user/answers"),
  );

  server.tool(
    "get_zhihu_user_articles",
    "Up to 20 articles a Zhihu account has published, with text and like and comment counts. 1 credit. There are no further pages. Content is in Chinese.",
    {
      username: z.string().min(1).describe("Zhihu username: the last part of a profile link, or the link itself. Not the display name: find the username with search_zhihu_users. Example: hua-wei-62-16."),
    },
    post("user/articles"),
  );

  server.tool(
    "get_zhihu_user_pins",
    "Ideas (pins, Zhihu's short posts) of an account, newest first, 20 a page, with images and like, comment, repost and collect counts. 1 credit per page. Content is in Chinese.",
    {
      username: z.string().min(1).describe("Zhihu username: the last part of a profile link, or the link itself. Not the display name: find the username with search_zhihu_users. Example: hua-wei-62-16."),
      cursor: cursor(),
    },
    post("user/pins"),
  );

  server.tool(
    "get_zhihu_post",
    "One Zhihu answer or article with its full text, date, like, comment and collect counts and author. 1 credit. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Link of an answer or an article. Example: https://www.zhihu.com/question/314817883/answer/619744795"),
    },
    post("post"),
  );

  server.tool(
    "get_zhihu_post_comments",
    "The first 20 comments on a Zhihu answer or article, in Zhihu's order, with like and reply counts. 1 credit. There are no further pages: read the replies to a comment with get_zhihu_comment_replies. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Link of an answer or an article. Example: https://www.zhihu.com/question/314817883/answer/619744795"),
    },
    post("post/comments"),
  );

  server.tool(
    "get_zhihu_comment_replies",
    "Replies to one comment on a Zhihu answer or article, 20 a page, with likes and who is answered. 1 credit per page. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Link of an answer or an article. Example: https://www.zhihu.com/question/314817883/answer/619744795"),
      comment_id: z.string().min(1).describe("id of a comment with a reply_count above 0, from get_zhihu_post_comments. Example: 606669865."),
      cursor: cursor(),
    },
    post("post/comments/replies"),
  );

  server.tool(
    "get_zhihu_question",
    "A Zhihu question: title, description, topics, answer, follower, visit, comment and like counts, dates and who asked it. 1 credit. Content is in Chinese.",
    {
      question: z.string().min(1).describe("Question id or link. A link to one of its answers works too. Example: https://www.zhihu.com/question/314817883"),
    },
    post("question"),
  );

  server.tool(
    "get_zhihu_question_answers",
    "Top answers to a Zhihu question with full text, likes, comments, collects and thanks. 1 credit. Zhihu shows visitors only a few, often 3 to 5 and never more than 20, and there are no further pages. Content is in Chinese.",
    {
      question: z.string().min(1).describe("Question id or link. A link to one of its answers works too. Example: https://www.zhihu.com/question/314817883"),
      sort: z.enum(["default", "newest"]).optional().describe("Order of the results. Default default."),
    },
    post("question/answers"),
  );

  server.tool(
    "get_zhihu_question_comments",
    "Comments on a Zhihu question itself, not on its answers, 10 a page, in Zhihu's order. 1 credit per page. Content is in Chinese.",
    {
      question: z.string().min(1).describe("Question id or link. A link to one of its answers works too. Example: https://www.zhihu.com/question/314817883"),
      cursor: cursor(),
    },
    post("question/comments"),
  );

  server.tool(
    "get_zhihu_question_related",
    "Up to 5 questions Zhihu shows beside a question, with answer, follower and comment counts. 1 credit. Content is in Chinese.",
    {
      question: z.string().min(1).describe("Question id or link. A link to one of its answers works too. Example: https://www.zhihu.com/question/314817883"),
    },
    post("question/related"),
  );

  server.tool(
    "get_zhihu_column_posts",
    "The 10 newest articles, answers and ideas of a Zhihu column. 1 credit. Zhihu shows visitors no older ones. Content is in Chinese.",
    {
      column: z.string().min(1).describe("Column id or link. Find one with search_zhihu_columns. Example: pydatalysis."),
    },
    post("column/posts"),
  );

  server.tool(
    "get_zhihu_article_related",
    "Articles Zhihu recommends under an article, up to 12 a page, with text and like counts. 1 credit per page. Content is in Chinese.",
    {
      article: z.string().min(1).describe("Article id or link. Example: https://zhuanlan.zhihu.com/p/582594777"),
      cursor: cursor(),
    },
    post("article/related"),
  );

  server.tool(
    "get_zhihu_article_endorsement",
    "The line Zhihu shows under an article about who endorsed it, such as how many people liked it, and what kind of line it is. 1 credit. Content is in Chinese.",
    {
      article: z.string().min(1).describe("Article id or link. Example: https://zhuanlan.zhihu.com/p/582594777"),
    },
    post("article/endorsement"),
  );

  server.tool(
    "get_zhihu_pin",
    "One Zhihu idea (pin, a short post): text, images, dates, like, comment, repost and collect counts and author. 1 credit. A video idea also carries its cover image. Content is in Chinese.",
    {
      pin: z.string().min(1).describe("Id or link of an idea, Zhihu's short post. Example: https://www.zhihu.com/pin/2111886344028938886"),
    },
    post("pin"),
  );

  server.tool(
    "get_zhihu_pin_comments",
    "The first 20 comments on a Zhihu idea, in Zhihu's order, with like and reply counts. 1 credit. There are no further pages. Content is in Chinese.",
    {
      pin: z.string().min(1).describe("Id or link of an idea, Zhihu's short post. Example: https://www.zhihu.com/pin/2111886344028938886"),
    },
    post("pin/comments"),
  );
}
