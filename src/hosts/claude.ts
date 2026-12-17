// The Claude directory endpoint (connector + plugin scavio-ai/scavio-plugins). Bound to /claude.
import { CLAUDE_CLIENT_SOURCE } from "../lib/client.js";
import { reviewedMinimal } from "./toolsets.js";
import type { HostProfile } from "./types.js";

export const claude: HostProfile = {
  id: "claude",
  clientSource: CLAUDE_CLIENT_SOURCE,
  register: reviewedMinimal("Claude"),
};
