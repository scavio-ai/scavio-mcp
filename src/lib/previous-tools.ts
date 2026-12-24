/**
 * Keeps an app listing working while its tools move from /api/v1 to /api/v2.
 *
 * An app holds its own copy of the tool definitions: open chats, and listings whose directory has
 * not published the new ones yet, still send the old inputs. A call that only the old version
 * understands (an old page cursor, a sec_user_id, a filter v2 does not have) runs on the old one.
 * Delete with src/tools/v1/ before v1 of the social endpoints is switched off (2027-03-22).
 */
import type { RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

type Args = Record<string, unknown>;

/** The tools that have a v2. A v1-only tool of these platforms is the same in both sets. */
export const MOVED = /(^|_)(tiktok|youtube|instagram)(_|$)/;

const CURSORS = new Set(["cursor", "reply_cursor"]);
/** v2 cursors are our own tokens; v1 passes on the site's. */
const isV2Cursor = (v: string) => /^(c1\.|eyJrIjoi)/.test(v);
/** Old inputs that only size a page: v2 has its own page size, so they never decide the version. */
const SIZE_ONLY = new Set(["count", "min_time"]);

const shapeOf = (tool: RegisteredTool): Record<string, z.ZodType> => (tool.inputSchema as z.ZodObject | undefined)?.shape ?? {};
const isDefault = (schema: z.ZodType, value: unknown): boolean => {
  const none = schema.safeParse(undefined);
  return none.success && none.data === value;
};

/** `v1` when only the old tool understands these inputs, else the inputs for the new one. */
export function route(args: unknown, now: RegisteredTool, old: RegisteredTool): { v1: true } | { v1: false; args: unknown } {
  if (!args || typeof args !== "object" || Array.isArray(args)) return { v1: false, args };
  const a: Args = { ...(args as Args) };
  const next = shapeOf(now), prev = shapeOf(old);
  // v2 profiles carry no sec_user_id, so a caller with the old definition may send the username in its place.
  if (typeof a.sec_user_id === "string" && a.sec_user_id.length < 40 && "username" in next && !a.username) {
    a.username = a.sec_user_id;
    delete a.sec_user_id;
  }
  for (const [key, value] of Object.entries(a)) {
    if (value === undefined || value === null || value === "") delete a[key];
    else if (CURSORS.has(key)) {
      if (String(value) === "0") delete a[key];
      else if (!isV2Cursor(String(value))) return { v1: true };
    } else if (!(key in next) && key in prev && !SIZE_ONLY.has(key) && !isDefault(prev[key], value)) return { v1: true };
  }
  if ((now.inputSchema as z.ZodObject).safeParse(a).success) return { v1: false, args: a };
  return (old.inputSchema as z.ZodObject).safeParse(args).success ? { v1: true } : { v1: false, args };
}

/** No second try after this long: the app's own time limit would end the call first. */
const RETRY_WITHIN_MS = 30_000;

/** True when a failed v2 call can be answered by v1 with the same inputs. Failed calls are not charged. */
export function canRetryOnV1(result: CallToolResult, args: unknown, old: RegisteredTool, startedAt: number): boolean {
  const first = result.content[0];
  if (!result.isError || first?.type !== "text" || !/^Scavio API error \(5\d\d\)/.test(first.text)) return false;
  if (Date.now() - startedAt > RETRY_WITHIN_MS) return false;
  if (Object.entries((args ?? {}) as Args).some(([k, v]) => CURSORS.has(k) && v)) return false;
  return (old.inputSchema as z.ZodObject).safeParse(args ?? {}).success;
}
