/**
 * The platform's resources, as the Smarter Resources view shows them: each kind (the cli api's
 * `resources`) and its resources (`get`). Only a few well-known fields of a resource are read: the
 * items of `get` differ by kind, and some hold values, such as a secret's encrypted value, that the
 * view must never show.
 */
import type { CliGet, CliResource } from "./api";
import { isRecord } from "./yamlDoc";

export type KindRow = {
  kind: string;
  /** The kind's plural, for display, e.g. "LLM Clients". */
  plural: string;
  /** Whether resources of the kind can be deployed and undeployed. */
  deployable: boolean;
};

export type ResourceRow = {
  kind: string;
  name: string;
  description?: string;
  /** Whether the resource is deployed, for the kinds that report it. */
  deployed?: boolean;
  /** When the resource last changed, as the platform reports it (ISO 8601). */
  updatedAt?: string;
};

/** The kinds, sorted by name. */
export function kindRows(resources: CliResource[]): KindRow[] {
  return resources
    .filter((r) => typeof r.APIKind === "string" && r.APIKind)
    .map((r) => ({
      kind: r.APIKind,
      plural: r.DisplayPlural || r.Plural || r.APIKind,
      deployable: r.Deployable === true,
    }))
    .sort((a, b) => a.kind.localeCompare(b.kind));
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/**
 * The resources of a `get` response, sorted by name, and how many items had no name. Kinds name
 * their items differently: most by `name`, a Provider by its manifest's `metadata.name`, a User by
 * `username`. An item without one of them can't be described, so it isn't listed.
 */
export function resourceRows(
  kind: string,
  listing: CliGet,
): { rows: ResourceRow[]; unnamed: number } {
  const rows: ResourceRow[] = [];
  let unnamed = 0;
  for (const item of listing.data.items) {
    const metadata = isRecord(item.metadata) ? item.metadata : {};
    const name = text(item.name) ?? text(metadata.name) ?? text(item.username);
    if (!name) {
      unnamed++;
      continue;
    }
    rows.push({
      kind,
      name,
      description: text(item.description) ?? text(metadata.description),
      deployed: typeof item.deployed === "boolean" ? item.deployed : undefined,
      updatedAt: text(item.updatedAt),
    });
  }
  return { rows: rows.sort((a, b) => a.name.localeCompare(b.name)), unnamed };
}

/** Whether a value names a resource: a kind and a name, as a view item or a command argument. */
export function isResourceRef(
  value: unknown,
): value is { kind: string; name: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { kind?: unknown }).kind === "string" &&
    typeof (value as { name?: unknown }).name === "string"
  );
}
