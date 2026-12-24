/** The tool sets the HTTP server serves, each built once (see lib/tool-registry.ts). */
import type { HostProfile } from "../hosts/types.js";
import { MOVED } from "../lib/previous-tools.js";
import { mergeToolSets, sharedToolSet, type ToolSet } from "../lib/tool-registry.js";
import { registerPlatform, registerUsage, resolvePlatforms } from "./index.js";

export async function hostToolSet(host: HostProfile): Promise<ToolSet> {
  const build = (r: HostProfile["register"]) => sharedToolSet(`host:${r.set}`, r);
  if (!host.register.previous) return build(host.register);
  const [now, old] = await Promise.all([build(host.register), build(host.register.previous)]);
  return { ...now, previous: new Map([...old.byName].filter(([name]) => MOVED.test(name))) };
}

/**
 * The /mcp set for a platform selection. Built per platform, not per selection:
 * a caller can write endless combinations, but only of the platforms we have.
 */
export async function platformToolSet(selection: string | undefined): Promise<ToolSet> {
  const platforms = resolvePlatforms(selection).map((key) =>
    sharedToolSet(`platform:${key}`, (server, getClient) => registerPlatform(server, getClient, key)),
  );
  return mergeToolSets(await Promise.all([...platforms, sharedToolSet("usage", registerUsage)]));
}
