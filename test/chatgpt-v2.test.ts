import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { MOVED } from "../src/lib/previous-tools.js";
import { callTool, type RequestContext } from "../src/lib/tool-registry.js";
import { hostToolSet } from "../src/tools/shared.js";

const host = (id: string) => HOSTS.find((h) => h.id === id)!;
const ctx: RequestContext = { client: new ScavioClient("sk_v2"), source: "test" };

/** Calls one tool of a listing and returns every request it made. `answer` gets the request number. */
async function call(id: string, tool: string, args: unknown, answer: (n: number) => Response = () => Response.json({ data: {} })) {
  const original = globalThis.fetch;
  const seen: { path: string; body: unknown }[] = [];
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    seen.push({ path: new URL(String(url)).pathname, body: JSON.parse(String(init.body)) });
    return answer(seen.length);
  }) as typeof fetch;
  try {
    const result = await callTool(await hostToolSet(host(id)), tool, args, ctx, {});
    return { seen, result: result as { isError?: boolean; content: { text: string }[] } };
  } finally {
    globalThis.fetch = original;
  }
}
const paths = async (...a: Parameters<typeof call>) => (await call(...a)).seen.map((s) => s.path);
const down = () => Response.json({ error: "did not answer in time" }, { status: 503 });

test("/chatgpt calls v2, /claude still calls v1", async () => {
  const calls: [string, object, string][] = [
    ["get_tiktok_profile", { username: "nike" }, "tiktok/profile"], ["search_tiktok_videos", { keyword: "a" }, "tiktok/search/videos"],
    ["search_youtube", { search: "a" }, "youtube/search"], ["get_youtube_channel", { channel_id: "@nasa" }, "youtube/channel"],
    ["get_youtube_transcript", { video_id: "dQw4w9WgXcQ" }, "youtube/transcript"],
    ["get_instagram_user_posts", { username: "nasa" }, "instagram/user/posts"], ["get_instagram_post", { shortcode: "DUajw4YkorV" }, "instagram/post"],
  ];
  for (const [tool, args, path] of calls) {
    assert.deepEqual(await paths("chatgpt", tool, args), [`/api/v2/${path}`]);
    assert.deepEqual(await paths("claude", tool, args), [`/api/v1/${path}`]);
  }
  assert.deepEqual(await paths("chatgpt", "search_instagram_reels", { keyword: "a" }), ["/api/v1/instagram/search/reels"]);
});

test("inputs only the old definition has keep running on v1", async () => {
  const old: [string, object, string][] = [
    ["get_tiktok_user_posts", { sec_user_id: "MS4wLjABAAAAv7iSuuXDJGDvJkmH_vz1qkDZYo1apxgzaxdBSeIuPiM", cursor: "0" }, "tiktok/user/posts"],
    ["search_tiktok_videos", { keyword: "a", cursor: "20", count: 20 }, "tiktok/search/videos"],
    ["search_tiktok_videos", { keyword: "a", publish_time: "7" }, "tiktok/search/videos"],
    ["search_youtube", { search: "a", duration: "short" }, "youtube/search"],
    ["get_youtube_comments", { video_id: "dQw4w9WgXcQ", cursor: "Eg0SC2RRdzR3OVdnWGNRGAYykwMK" }, "youtube/comments"],
    ["get_youtube_comment_replies", { video_id: "dQw4w9WgXcQ", reply_cursor: "Eg0SC2RRdzR3OVdn" }, "youtube/comments/replies"],
    ["get_instagram_user_posts", { username: "nasa", cursor: "C01fBAYpBRZDZR9VD1F9" }, "instagram/user/posts"],
  ];
  for (const [tool, args, path] of old) assert.deepEqual(await paths("chatgpt", tool, args), [`/api/v1/${path}`], `${tool} ${JSON.stringify(args)}`);
});

test("old inputs v2 understands go to v2", async () => {
  const first = await call("chatgpt", "search_tiktok_videos", { keyword: "a", cursor: "0", count: 20, sort_type: "0", publish_time: "0" });
  assert.deepEqual(first.seen, [{ path: "/api/v2/tiktok/search/videos", body: { keyword: "a" } }]);
  const byName = await call("chatgpt", "get_tiktok_user_posts", { sec_user_id: "nike" });
  assert.deepEqual(byName.seen, [{ path: "/api/v2/tiktok/user/posts", body: { username: "nike" } }]);
  for (const cursor of ["c1.eyJ0IjoicHQxIn0", "eyJrIjoicCIsInQiOiJwdDEifQ"])
    assert.deepEqual(await paths("chatgpt", "get_youtube_comments", { video_id: "dQw4w9WgXcQ", cursor }), ["/api/v2/youtube/comments"]);
});

test("a failed v2 call is answered by v1; other errors and v2 pages are not repeated", async () => {
  const ok = await call("chatgpt", "search_youtube", { search: "a" }, (n) => (n === 1 ? down() : Response.json({ data: { results: [{ title: "t" }] } })));
  assert.deepEqual(ok.seen.map((s) => s.path), ["/api/v2/youtube/search", "/api/v1/youtube/search"]);
  assert.ok(!ok.result.isError);
  assert.equal((await paths("chatgpt", "search_youtube", { search: "a", cursor: "eyJrIjoicCJ9" }, down)).length, 1);
  assert.equal((await paths("chatgpt", "get_tiktok_user_posts", { username: "nike" }, down)).length, 1);
  assert.equal((await paths("chatgpt", "search_walmart", { query: "tv" }, down)).length, 1);
  for (const status of [402, 404]) assert.equal((await paths("chatgpt", "search_youtube", { search: "a" }, () => Response.json({ error: "x" }, { status }))).length, 1);
});

test("v2 answers keep the video's own dates and lose the billing counters", async () => {
  const { result } = await call("chatgpt", "get_tiktok_video", { video_id: "7690005332692634910" }, () =>
    Response.json({ data: { video_id: "1", created_at: "2026-09-27T00:28:28.000Z" }, credits_used: 1, credits_remaining: 9, response_time: 3 }));
  assert.deepEqual(JSON.parse(result.content[0].text), { data: { video_id: "1", created_at: "2026-09-27T00:28:28.000Z" } });
});

test("/chatgpt texts name only tools it has, without pricing, and the list stays under the size ChatGPT takes", async () => {
  const { tools } = await hostToolSet(host("chatgpt"));
  const names = new Set(tools.map((t) => t.name));
  for (const tool of tools.filter((t) => MOVED.test(t.name))) {
    const words = JSON.stringify([tool.description, tool.inputSchema]);
    assert.ok(tool.description, `${tool.name} has no description`);
    for (const [ref] of words.matchAll(/\b(?:get|search|find|resolve)_[a-z0-9]+(?:_[a-z0-9]+)+\b/g)) assert.ok(names.has(ref), `${tool.name} names ${ref}`);
    assert.ok(!/credit|billed|charged|\bfree\b/i.test(words), `${tool.name}: ${words}`);
  }
  assert.ok(JSON.stringify(tools).length < 600 * 1024, `${JSON.stringify(tools).length}`);
});
