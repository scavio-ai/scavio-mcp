import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { shapeResponse } from "../src/lib/trim-response.js";
import { callTool, type RequestContext } from "../src/lib/tool-registry.js";
import { loadCatalog } from "../src/tools/catalog.js";
import { hostToolSet, platformToolSet } from "../src/tools/shared.js";

const calls = JSON.parse(readFileSync(new URL("./fixtures/social-calls.json", import.meta.url), "utf8")) as { tool: string; path: string; body: Record<string, unknown> }[];
const LISTED_CALLS: [string, object][] = [
  ["get_tiktok_user_posts", { sec_user_id: "MS4wLjABAAAA-example-example" }], ["search_tiktok_videos", { keyword: "a" }],
  ["search_youtube", { search: "a", duration: "short" }], ["get_youtube_video", { video_id: "dQw4w9WgXcQ" }],
  ["get_instagram_user_posts", { username: "nasa" }], ["get_instagram_post", { shortcode: "DUajw4YkorV" }],
];
const ctx: RequestContext = { client: new ScavioClient("sk_social"), source: "test" };

async function sent(tool: string, args: unknown, answer: unknown = { data: {} }) {
  const original = globalThis.fetch;
  let seen: { path: string; body: unknown } | undefined;
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    seen = { path: new URL(String(url)).pathname, body: JSON.parse(String(init.body)) };
    return Response.json(answer);
  }) as typeof fetch;
  try {
    const result = await callTool(await platformToolSet("all"), tool, args, ctx, {});
    return { seen, result: result as { isError?: boolean; content: { text: string }[] } };
  } finally {
    globalThis.fetch = original;
  }
}

test("every social endpoint has a tool that posts the inputs unchanged", async () => {
  assert.equal(new Set(calls.map((c) => c.path)).size, 99 + 187);
  for (const c of calls) {
    const { seen, result } = await sent(c.tool, c.body);
    assert.ok(!result.isError, `${c.tool}: ${result.content[0].text}`);
    assert.deepEqual(seen, { path: c.path, body: c.body }, c.tool);
  }
});

test("tools without a v2 twin stay on v1", async () => {
  assert.equal((await sent("get_tiktok_shop_product", { product_id: "1732293553906094315", region: "GB" })).seen?.path, "/api/v1/tiktok-shop/product");
  assert.equal((await sent("search_instagram_users", { keyword: "nasa" })).seen?.path, "/api/v1/instagram/search/users");
  assert.equal((await sent("search_tiktok_ads", { keyword: "shoes" })).seen?.path, "/api/v1/tiktok/ads/search");
  const kept: [string, object, string][] = [
    ["get_tiktok_hashtag_videos", { hashtag_id: "1" }, "tiktok/hashtag/videos"], ["search_tiktok_music", { keyword: "a" }, "tiktok/search/music"],
    ["get_tiktok_music_chart", {}, "tiktok/music/chart"], ["search_instagram_hashtags", { keyword: "a" }, "instagram/search/hashtags"],
    ["get_youtube_channel_shorts", { channel_id: "@nasa" }, "youtube/channel/shorts"], ["get_tweet_comments", { tweet_id: "1" }, "x/tweet/comments"],
    ["get_tweet_retweeters", { tweet_id: "1" }, "x/tweet/retweeters"], ["get_x_user_replies", { screen_name: "nasa" }, "x/user/replies"],
    ["get_x_user_followers", { screen_name: "nasa" }, "x/user/followers"], ["get_x_user_followings", { screen_name: "nasa" }, "x/user/followings"],
    ["search_x_communities", { keyword: "a" }, "x/search/communities"],
  ];
  for (const [tool, args, path] of kept) assert.equal((await sent(tool, args)).seen?.path, `/api/v1/${path}`);
});

test("count caps what is shown and is not posted, and the cut is reported", async () => {
  const videos = [1, 2, 3].map((n) => ({ video_id: `${n}` }));
  const { seen, result } = await sent("search_tiktok_videos", { keyword: "a", count: 2 }, { data: { videos, next_cursor: "c1.x" } });
  assert.deepEqual(seen?.body, { keyword: "a" });
  const out = JSON.parse(result.content[0].text);
  assert.equal(out.data.videos.length, 2);
  assert.equal(out.data.next_cursor, "c1.x");
  assert.match(out._truncated["data.videos"], /2 of 3/);
});

test("long story texts are cut in lists and the cut is marked", () => {
  const out = shapeResponse({ data: { posts: [{ text: "x".repeat(4000) }, { text: "short" }] } }, { clip: { text: 3000 } });
  assert.deepEqual(out, { data: { posts: [{ text: "x".repeat(3000), text_clipped: true }, { text: "short" }] } });
});

test("app listings take no new platform, and all but ChatGPT stay on v1", async () => {
  const sets = [...new Map(HOSTS.map((h) => [h.register.set, h])).values()];
  const added = new Set(calls.filter((c) => c.path.startsWith("/api/v1/")).map((c) => c.tool));
  const original = globalThis.fetch;
  const paths: string[] = [];
  globalThis.fetch = (async (url: unknown) => {
    paths.push(new URL(String(url)).pathname);
    return Response.json({ data: {} });
  }) as typeof fetch;
  try {
    for (const host of sets) {
      const set = await hostToolSet(host);
      assert.deepEqual(set.tools.filter((t) => added.has(t.name)), [], host.id);
      if (host.id === "chatgpt") continue; // on v2: see chatgpt-v2.test.ts
      for (const c of LISTED_CALLS) if (set.tools.some((t) => t.name === c[0])) await callTool(set, c[0], c[1], ctx, {});
    }
  } finally {
    globalThis.fetch = original;
  }
  assert.ok(paths.length >= LISTED_CALLS.length);
  assert.deepEqual(paths.filter((p) => !p.startsWith("/api/v1/")), []);
});

test("the new platforms are found in search mode by the way people ask", async () => {
  const { search } = await loadCatalog();
  const cases: [string, string][] = [
    ["search hacker news stories", "search_hackernews"], ["bluesky profile", "get_bluesky_profile"],
    ["rednote notes about sunscreen", "search_xiaohongshu"], ["stack overflow question answers", "get_stackoverflow_post_answers"],
    ["telegram channel posts", "get_telegram_channel_posts"], ["substack posts about chips", "search_substack_posts"],
    ["medium stories by tag", "get_medium_tag_posts"], ["wechat article comments", "get_wechat_article_comments"],
    ["wechat channels video", "get_wechat_channels_video"], ["product hunt launches today", "get_producthunt_trending"],
    ["truth social posts of an account", "get_truthsocial_user_posts"], ["mastodon trending posts", "get_mastodon_trending"],
    ["douban movie rating", "search_douban"], ["zhihu hot list", "get_zhihu_trending"], ["discord server member count", "get_discord_server"],
  ];
  const missed = cases.filter(([q, t]) => !search.search(q, 5).hits.some((h) => h.name === t));
  assert.deepEqual(missed, []);
});

test("every new tool states its price, in English and in short", async () => {
  const { byName } = await loadCatalog();
  for (const c of calls) {
    const { description } = byName.get(c.tool)!;
    assert.match(description, /\b\d+ credits?\b/, c.tool);
    assert.match(description, /^[\x20-\x7e]+$/, c.tool);
    assert.ok(description.length <= 500, `${c.tool}: ${description.length}`);
  }
});
