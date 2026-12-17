// The ChatGPT / Codex plugin directory endpoint. Published listing 2026-12-03; bound to /chatgpt.
import { CHATGPT_CLIENT_SOURCE } from "../lib/client.js";
import { reviewedBroad } from "./toolsets.js";
import type { HostProfile } from "./types.js";

export const chatgpt: HostProfile = {
  id: "chatgpt",
  clientSource: CHATGPT_CLIENT_SOURCE,
  register: reviewedBroad("ChatGPT"),
};
