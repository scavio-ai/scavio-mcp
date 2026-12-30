import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// WeChat Official Accounts: 8 endpoints under /api/v1/wechat/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerWechatTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/wechat/");

  server.tool(
    "search_wechat",
    "Articles by WeChat official accounts that match a keyword, up to 20, with title, summary, cover, account name and date. 6 credits (12 from January 31, 2027). There are no further pages. Takes 20 to 40 seconds. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: Tesla."),
      category: z.enum(["all", "latest", "hot"]).optional().describe("WeChat's own search tabs: all, latest or hot articles. Default all."),
    },
    post("search"),
  );

  server.tool(
    "get_wechat_account",
    "On WeChat, an official account: name, original ID, description, avatar and whether it is a subscription or a service account. 6 credits (12 from January 31, 2027). WeChat publishes no follower counts. There is no search for accounts. Content is in Chinese.",
    {
      account: z.string().min(1).describe("WeChat ID of the official account, its original ID (gh_...), or a link to one of its articles. Not a personal WeChat ID. Example: rmrbwx."),
    },
    post("account"),
  );

  server.tool(
    "get_wechat_account_articles",
    "On WeChat, the latest articles of an official account, newest first, up to 30 a page. 6 credits (12 from January 31, 2027) per page. For some accounts WeChat gives only the first page. position is the article's place in the push it was sent with: 1 is the headline. Content is in Chinese.",
    {
      account: z.string().min(1).describe("WeChat ID of the official account, its original ID (gh_...), its exact full name, or a link to one of its articles. Not a personal WeChat ID. Example: rmrbwx."),
      cursor: cursor(),
    },
    post("account/articles"),
  );

  server.tool(
    "get_wechat_account_articles_today",
    "On WeChat, articles an official account published today, China time. 6 credits (12 from January 31, 2027) per page. Empty when it has not published today. Content is in Chinese.",
    {
      account: z.string().min(1).describe("WeChat ID of the official account, its original ID (gh_...), its exact full name, or a link to one of its articles. Not a personal WeChat ID. Example: rmrbwx."),
      cursor: cursor(),
    },
    post("account/articles/today"),
  );

  server.tool(
    "get_wechat_article",
    "On WeChat, one article in full: text, images, author, account, hashtags, date and the region it was published from. 4 credits (8 from January 31, 2027). The HTML is left out of this answer: text and images carry the article. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Article link on mp.weixin.qq.com, as returned by search_wechat and get_wechat_account_articles. Temporary links that carry a signature and timestamp may not open. Example: https://mp.weixin.qq.com/s?__biz=MjM5MjAxNDM4MA==&mid=2667051955&idx=1&sn=cd228e040159aeb81a09650fe29bfcd9"),
    },
    post("article", { dropKeys: ["html"] }),
  );

  server.tool(
    "get_wechat_article_metrics",
    "On WeChat, read, like, recommend (Wow), share, favorite and comment counts of an article. 4 credits (8 from January 31, 2027). WeChat shows a read count above 100,000 as 100001. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Article link on mp.weixin.qq.com, as returned by search_wechat and get_wechat_account_articles. Temporary links that carry a signature and timestamp may not open. Example: https://mp.weixin.qq.com/s?__biz=MjM5MjAxNDM4MA==&mid=2667051955&idx=1&sn=cd228e040159aeb81a09650fe29bfcd9"),
    },
    post("article/metrics"),
  );

  server.tool(
    "get_wechat_article_comments",
    "On WeChat, the comments shown under an article, up to 260 in one answer, with like and reply counts, date and the commenter's country and province. 5 credits (10 from January 31, 2027). An account chooses which comments it shows. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Article link on mp.weixin.qq.com, as returned by search_wechat and get_wechat_account_articles. Temporary links that carry a signature and timestamp may not open. Example: https://mp.weixin.qq.com/s?__biz=MjM5MjAxNDM4MA==&mid=2667051955&idx=1&sn=cd228e040159aeb81a09650fe29bfcd9"),
    },
    post("article/comments"),
  );

  server.tool(
    "get_wechat_comment_replies",
    "On WeChat, replies to one comment under an article, with like count, date and the author's country and province. 5 credits (10 from January 31, 2027) per page. Reply ids count up from 1 inside each comment. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Article link on mp.weixin.qq.com, as returned by search_wechat and get_wechat_account_articles. Temporary links that carry a signature and timestamp may not open. Example: https://mp.weixin.qq.com/s?__biz=MzkxMzI2NjEyMQ==&mid=2247495969&idx=1&sn=33559c2b635ab1ea6a0bf8e68a716eff"),
      comment_id: z.string().min(1).describe("id of a comment from get_wechat_article_comments of the same article, with reply_count above 0. Example: 464459030404794990."),
      cursor: cursor(),
    },
    post("article/comments/replies"),
  );
}
