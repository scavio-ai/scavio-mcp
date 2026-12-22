import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSTS } from "../src/hosts/index.js";
import { ApiError } from "../src/lib/errors.js";
import { callTool } from "../src/lib/tool-registry.js";
import type { ScavioClient } from "../src/lib/client.js";
import { CHATGPT_OUT_OF_CREDITS, OUT_OF_CREDITS } from "../src/tools/chatgpt-app.js";
import { hostToolSet } from "../src/tools/shared.js";

/** A client whose every method fails the way the API does on an empty balance. */
const broke = new Proxy({}, {
  get: () => async () => {
    throw new ApiError(402, "Insufficient credits", undefined, "https://dashboard.scavio.dev/billing");
  },
}) as ScavioClient;

async function outOfCreditsText(id: string): Promise<string> {
  const host = HOSTS.find((h) => h.id === id)!;
  const ctx = { client: broke, source: host.clientSource, outOfCredits: host.outOfCredits };
  const result = await callTool(await hostToolSet(host), "extract_url", { url: "https://example.com" }, ctx, {});
  assert.equal(result.isError, true);
  return (result.content[0] as { text: string }).text;
}

test("/chatgpt says to stop and links only to the credits page", async () => {
  const text = await outOfCreditsText("chatgpt");
  assert.equal(text, CHATGPT_OUT_OF_CREDITS);
  assert.deepEqual(text.match(/https?:\/\/\S+/g), ["https://scavio.dev/docs/credits"]);
  assert.ok(!/upgrade|top up|buy|billing|checkout|pricing/i.test(text));
});

test("other listings keep the plain text", async () => {
  for (const id of ["claude", "perplexity", "manus"]) assert.equal(await outOfCreditsText(id), OUT_OF_CREDITS);
});
