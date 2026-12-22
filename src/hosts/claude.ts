// The Claude directory endpoint (connector + plugin scavio-ai/scavio-plugins). Bound to /claude.
// Same set as /chatgpt (owner, 2026-12-22): a change to one changes both.
import { CLAUDE_CLIENT_SOURCE } from "../lib/client.js";
import { chatgptPlugin } from "./toolsets.js";
import type { HostProfile } from "./types.js";

export const claude: HostProfile = {
  id: "claude",
  clientSource: CLAUDE_CLIENT_SOURCE,
  register: chatgptPlugin("Claude"),
};
