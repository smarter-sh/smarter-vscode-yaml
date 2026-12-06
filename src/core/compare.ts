/**
 * Comparing a manifest with the platform's copy of its resource (the cli api's `describe`): which
 * fields apply would change, and the platform's manifest laid out like the local one, for a diff.
 */
import { isRecord } from "./yamlDoc";

export type ManifestChange = {
  /** The field's dotted path, e.g. spec.config.model, or spec.plugins[0]. */
  path: string;
  /**
   * changed: both have the field, with different values. added: only the manifest has it.
   * removed: only the platform has it, often a default that the manifest doesn't spell out.
   */
  change: "changed" | "added" | "removed";
};

/** Keys that the platform reports but that a manifest never sets. */
const PLATFORM_ONLY = new Set(["status"]);

/** A YAML or JSON value as JSON would carry it, so a date and its ISO string compare equal. */
function plain(value: unknown): unknown {
  if (value instanceof Date)
    return value.toISOString().endsWith("T00:00:00.000Z")
      ? value.toISOString().slice(0, 10)
      : value.toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (isRecord(value))
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, plain(v)]),
    );
  return value;
}

/**
 * Whether a value says anything: null, an empty list, and a mapping of nothing else, are Pydantic's
 * defaults.
 */
function present(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.values(value).some(present);
  return true;
}

/** A secret as the platform returns it: asterisks, then the value's last few characters. */
const MASKED = /^\*{4,}(.*)$/s;

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  // a masked value can't be compared: it is the same when its visible end is the manifest's.
  const masked = typeof b === "string" ? MASKED.exec(b) : null;
  if (masked && typeof a === "string") return a.endsWith(masked[1]);
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, i) => equal(item, b[i]));
  if (isRecord(a) && isRecord(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every(
      (key) => (!present(a[key]) && !present(b[key])) || equal(a[key], b[key]),
    );
  }
  return false;
}

function join(path: string, key: string): string {
  return path ? `${path}.${key}` : key;
}

/**
 * The fields of a manifest that differ from the platform's copy, in the manifest's order. Mappings
 * are compared key by key; a list that differs is one change. A null, an empty list or mapping and a
 * missing key are the same, as they are to Pydantic. A secret that the platform masks (`****abcd`)
 * is the same as a manifest's value that ends with its visible characters.
 */
export function manifestChanges(
  local: unknown,
  remote: unknown,
): ManifestChange[] {
  const changes: ManifestChange[] = [];
  const walk = (a: unknown, b: unknown, path: string) => {
    if (isRecord(a) && isRecord(b)) {
      for (const key of Object.keys(a)) {
        if (!path && PLATFORM_ONLY.has(key)) continue;
        const inA = present(a[key]);
        const inB = present(b[key]);
        if (inA && !inB)
          changes.push({ path: join(path, key), change: "added" });
        else if (inA) walk(a[key], b[key], join(path, key));
      }
      for (const key of Object.keys(b)) {
        if (!path && PLATFORM_ONLY.has(key)) continue;
        const inA = present(a[key]);
        const inB = present(b[key]);
        if (inB && !inA)
          changes.push({ path: join(path, key), change: "removed" });
      }
      return;
    }
    if (!equal(a, b)) changes.push({ path, change: "changed" });
  };
  walk(plain(local), plain(remote), "");
  return changes;
}

/**
 * The platform's manifest with its mappings' keys in the local manifest's order, and the keys that
 * only the platform has after them, so that a diff shows what differs rather than how it's ordered.
 */
export function alignKeys(remote: unknown, local: unknown): unknown {
  if (Array.isArray(remote))
    return remote.map((item, i) =>
      alignKeys(item, Array.isArray(local) ? local[i] : undefined),
    );
  if (!isRecord(remote)) return remote;
  const order = isRecord(local) ? Object.keys(local) : [];
  const keys = [
    ...order.filter((key) => key in remote),
    ...Object.keys(remote).filter((key) => !order.includes(key)),
  ];
  return Object.fromEntries(
    keys.map((key) => [
      key,
      alignKeys(remote[key], isRecord(local) ? local[key] : undefined),
    ]),
  );
}

/** A short account of the changes, for a confirmation: at most `limit` lines. */
export function changeSummary(changes: ManifestChange[], limit = 12): string {
  const shown = changes.filter((c) => c.change !== "removed");
  const removed = changes.length - shown.length;
  const lines = shown
    .slice(0, limit)
    .map((c) => `${c.change === "added" ? "+" : "~"} ${c.path}`);
  if (shown.length > limit) lines.push(`... and ${shown.length - limit} more`);
  if (removed)
    lines.push(
      `${removed} field(s) set on the platform aren't in the manifest (often defaults).`,
    );
  return lines.join("\n");
}
