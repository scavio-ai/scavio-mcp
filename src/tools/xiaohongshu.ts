import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Xiaohongshu: 18 endpoints under /api/v1/xiaohongshu/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerXiaohongshuTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/xiaohongshu/");

  server.tool(
    "search_xiaohongshu",
    "Xiaohongshu (RedNote) notes that match a keyword, up to 20 a page, with like, collect, comment and share counts, images and author. 4 credits (8 from January 31, 2027) per page. The text can be cut short: get_xiaohongshu_post has it in full. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: starbucks."),
      sort: z.enum(["relevance", "newest", "most_liked", "most_commented", "most_collected"]).optional().describe("Order of the results. Default relevance."),
      type: z.enum(["all", "image", "video"]).optional().describe("Image notes, video notes or both. Default all."),
      published: z.enum(["any_time", "last_24_hours", "last_7_days", "last_30_days", "last_6_months", "last_1_year"]).optional().describe("When the note was published. Default any_time."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "search_xiaohongshu_users",
    "On Xiaohongshu, accounts that match a keyword, up to 20 a page, with their verification. 4 credits (8 from January 31, 2027) per page. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: starbucks."),
      account_type: z.enum(["general", "verified_individual", "business"]).optional().describe("Unverified accounts, verified people or verified businesses. All when left out."),
      follower_range: z.enum(["under_100", "100_to_1k", "1k_to_10k", "10k_to_100k", "over_100k"]).optional().describe("Number of followers."),
      cursor: cursor(),
    },
    post("search/users"),
  );

  server.tool(
    "get_xiaohongshu_search_suggestions",
    "What the Xiaohongshu search box suggests for a text, usually 12 to 15 rows. 4 credits (8 from January 31, 2027). A row of type user is a suggested account and carries it in user. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: iphone."),
    },
    post("search/suggestions"),
  );

  server.tool(
    "search_xiaohongshu_products",
    "Products in the Xiaohongshu shop that match a keyword, up to 20 a page, with price, stock, units sold and shop. 4 credits (8 from January 31, 2027) per page. Content is in Chinese.",
    {
      keyword: z.string().min(1).describe("Search words. Example: sunscreen."),
      cursor: cursor(),
    },
    post("search/products"),
  );

  server.tool(
    "get_xiaohongshu_profile",
    "On Xiaohongshu, an account: name, bio, avatar, region, follower, following and post counts, and the likes and collects its notes received. 4 credits (8 from January 31, 2027). Content is in Chinese.",
    {
      user_id: z.string().min(1).describe("User id or profile link. Example: 5c908b6d00000000100287d3."),
    },
    post("profile"),
  );

  server.tool(
    "get_xiaohongshu_user_posts",
    "On Xiaohongshu, an account's notes, pinned ones first, 20 or more a page, with title, cover, date and like count. 4 credits (8 from January 31, 2027) per page. Xiaohongshu leaves the other counts and the text out of this list: get_xiaohongshu_post has them. Content is in Chinese.",
    {
      user_id: z.string().min(1).describe("User id or profile link. Example: 5c908b6d00000000100287d3."),
      cursor: cursor(),
    },
    post("user/posts"),
  );

  server.tool(
    "get_xiaohongshu_user_followers",
    "On Xiaohongshu, accounts that follow an account, up to 20 a page. 4 credits (8 from January 31, 2027) per page. Many accounts hide this list, and the answer is then empty. Content is in Chinese.",
    {
      user_id: z.string().min(1).describe("User id or profile link. Example: 5c908b6d00000000100287d3."),
      cursor: cursor(),
    },
    post("user/followers"),
  );

  server.tool(
    "get_xiaohongshu_user_following",
    "On Xiaohongshu, accounts an account follows, up to 20 a page, with bio and verification. 4 credits (8 from January 31, 2027) per page. Many accounts hide this list, and the answer is then empty. Content is in Chinese.",
    {
      user_id: z.string().min(1).describe("User id or profile link. Example: 63fc9210000000001002a65d."),
      cursor: cursor(),
    },
    post("user/following"),
  );

  server.tool(
    "get_xiaohongshu_post",
    "On Xiaohongshu, one note in full: text, images, topics, like, collect, comment and share counts, and author. 4 credits (8 from January 31, 2027). For the video file use get_xiaohongshu_post_video. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Note link, share link (xhslink.com) or note id. Send a link from our responses unchanged, with its xsec_token. Example: https://www.xiaohongshu.com/explore/6b0a6ee3000000002501d310"),
    },
    post("post"),
  );

  server.tool(
    "get_xiaohongshu_post_video",
    "On Xiaohongshu, the video file of a video note, with its length and size. 4 credits (8 from January 31, 2027). Content is in Chinese.",
    {
      url: z.string().min(1).describe("Note link, share link (xhslink.com) or note id. Send a link from our responses unchanged, with its xsec_token. Example: https://www.xiaohongshu.com/explore/6b09c7b1000000002a029cb7"),
    },
    post("post/video"),
  );

  server.tool(
    "get_xiaohongshu_post_comments",
    "On Xiaohongshu, top-level comments on a note, up to 15 a page, with like and reply counts, region, images and the first replies. 4 credits (8 from January 31, 2027) per page. The default order changes between calls, so pages can repeat or miss a comment: newest is stable. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Note link, share link (xhslink.com) or note id. Send a link from our responses unchanged, with its xsec_token. Example: https://www.xiaohongshu.com/explore/6b0a6ee3000000002501d310"),
      sort: z.enum(["default", "newest", "most_liked"]).optional().describe("Order of the results. Default default."),
      cursor: cursor(),
    },
    post("post/comments"),
  );

  server.tool(
    "get_xiaohongshu_comment_replies",
    "On Xiaohongshu, replies to one comment on a note, up to 10 a page. 4 credits (8 from January 31, 2027) per page. Xiaohongshu hides the user ids here, so authors carry their red_id and name. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Note link, share link (xhslink.com) or note id. Send a link from our responses unchanged, with its xsec_token. Example: https://www.xiaohongshu.com/explore/6b0a6ee3000000002501d310"),
      comment_id: z.string().min(1).describe("id of a comment from get_xiaohongshu_post_comments of the same note. Example: 6b0a6ef4000000002d01218d."),
      cursor: cursor(),
    },
    post("post/comments/replies"),
  );

  server.tool(
    "get_xiaohongshu_hashtag",
    "On Xiaohongshu, a hashtag topic: name, description, view count and how many notes discuss it. 4 credits (8 from January 31, 2027). Content is in Chinese.",
    {
      topic_id: z.string().min(1).describe("Topic id from the topics of a post, or a topic link. Example: 5a438d9d800086066172097e."),
    },
    post("hashtag"),
  );

  server.tool(
    "get_xiaohongshu_hashtag_posts",
    "On Xiaohongshu, notes under a hashtag topic, up to 20 a page, with title, images, date and like count. 4 credits (8 from January 31, 2027) per page. Other counts and the text are often missing here: get_xiaohongshu_post has them. Content is in Chinese.",
    {
      topic_id: z.string().min(1).describe("Topic id from the topics of a post, or a topic link. Example: 5a438d9d800086066172097e."),
      sort: z.enum(["newest", "popular"]).optional().describe("Order of the results. Default newest."),
      cursor: cursor(),
    },
    post("hashtag/posts"),
  );

  server.tool(
    "get_xiaohongshu_trending",
    "Notes Xiaohongshu recommends on its explore page right now, about 20 a page, with title, cover and author name. 4 credits (8 from January 31, 2027) per page. Use get_xiaohongshu_post for the counts and the text. Content is in Chinese.",
    {
      cursor: cursor(),
    },
    post("trending"),
  );

  server.tool(
    "get_xiaohongshu_trending_searches",
    "The Xiaohongshu hot search list: usually 20 terms in rank order, with the heat figure the site shows. 4 credits (8 from January 31, 2027). Refreshed about once an hour. Content is in Chinese.",
    {},
    post("trending/searches"),
  );

  server.tool(
    "get_xiaohongshu_product",
    "One product in the Xiaohongshu shop: price, stock, units sold, category, images, attributes, and the shop with its rating and sales. 4 credits (8 from January 31, 2027). Content is in Chinese.",
    {
      product_id: z.string().min(1).describe("Product id from search_xiaohongshu_products, or a product link. Example: 67f24b49ee8f09000139bcd8."),
    },
    post("product"),
  );

  server.tool(
    "get_xiaohongshu_product_reviews",
    "On Xiaohongshu, buyer reviews of a product, 20 a page, with product, service and delivery ratings, text, images, tags and the variant bought. 4 credits (8 from January 31, 2027) per page. created_at is exact to the day. Content is in Chinese.",
    {
      product_id: z.string().min(1).describe("Product id from search_xiaohongshu_products, or a product link. Example: 67f24b49ee8f09000139bcd8."),
      sort: z.enum(["default", "newest"]).optional().describe("Order of the results. Default default."),
      cursor: cursor(),
    },
    post("product/reviews"),
  );
}
