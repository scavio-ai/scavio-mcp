/**
 * Forgive the argument mistakes models make most, without loosening a schema.
 *
 * ChatGPT and others send optional fields as null or "" instead of leaving them
 * out, and numeric ids as numbers. zod refuses both, the call is lost, and the
 * app's directory counts it as our error. The published inputSchema stays as
 * reviewed: this only runs after a parse has failed, and only touches the fields
 * zod complained about. The result is parsed again, so nothing invalid passes.
 */
export interface ArgIssue {
  code?: string;
  expected?: string;
  path: PropertyKey[];
}

/** JSON numbers cannot carry a leading zero, so "07306" may arrive as 7306: never guess these. */
const LEADING_ZERO_IDS = /upc|ean|gtin|barcode/i;
const POSTAL = /zip|postal/i;

function numberToString(key: string, value: number): string | undefined {
  if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) return undefined;
  if (LEADING_ZERO_IDS.test(key)) return undefined;
  const text = String(value);
  if (POSTAL.test(key) && !/^\d{5}$/.test(text)) return undefined;
  return text;
}

/** An object sent as JSON text, or undefined. */
function parseObject(text: string): object | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** A repaired copy of `args`, or null when no issue is one we forgive. Never mutates `args`. */
export function repairArgs(args: unknown, issues: readonly ArgIssue[]): Record<string, unknown> | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const copy = structuredClone(args) as Record<string, unknown>;
  let changed = false;
  for (const issue of issues) {
    if (issue.path.length === 0) continue;
    let parent: unknown = copy;
    for (const key of issue.path.slice(0, -1)) parent = (parent as Record<PropertyKey, unknown> | undefined)?.[key];
    if (!parent || typeof parent !== "object") continue;
    const last = issue.path[issue.path.length - 1];
    const holder = parent as Record<PropertyKey, unknown>;
    const value = holder[last];
    if ((value === null || value === "") && !Array.isArray(parent)) {
      delete holder[last];
      changed = true;
      continue;
    }
    if (issue.code !== "invalid_type") continue;
    let fixed: unknown;
    if (issue.expected === "string" && typeof value === "number") {
      // For an array item the field name is the element before the index.
      fixed = numberToString(String(issue.path.filter((p) => typeof p === "string").at(-1) ?? ""), value);
    } else if (issue.expected === "number" && typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) {
      fixed = Number(value);
    } else if (issue.expected === "boolean" && (value === "true" || value === "false")) {
      fixed = value === "true";
    } else if (issue.expected === "record" && typeof value === "string") {
      fixed = parseObject(value);
    }
    if (fixed === undefined) continue;
    holder[last] = fixed;
    changed = true;
  }
  return changed ? copy : null;
}
