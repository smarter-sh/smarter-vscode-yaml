/**
 * References between manifests: a field whose value is the name of another resource, e.g. an
 * ApiPlugin's spec.connection names an ApiConnection, and an LLMClient's spec.guardrails name
 * Guardrails. The schemas don't mark such fields in a machine-readable way, so they are found by
 * their descriptions' wording ("the name of an existing ApiConnection", "the names of the
 * Guardrails"), which follows the platform as it changes, plus the few that are worded otherwise.
 */
import { isScalar, isSeq, isMap, Node, Scalar } from "yaml";

import type { JsonSchema } from "./schema";
import { ManifestDocument, parseManifests, PathSegment, Span } from "./yamlDoc";

/** A field that names other resources: a path ("*" for each item of a list) and the kinds it may name. */
export type ReferenceField = { path: string[]; kinds: string[] };

/** A name in a manifest that refers to another resource. */
export type Reference = {
  /** The kinds that the name may be of: one, or e.g. every plugin kind. */
  kinds: string[];
  name: string;
  /** The span of the name, without its quotes. */
  span: Span;
  path: PathSegment[];
};

/** A manifest's own name: the resource that it defines. */
export type Definition = {
  kind: string;
  name: string;
  /** The span of metadata.name's value, without its quotes. */
  span: Span;
  /** The span of the whole manifest. */
  manifestSpan: Span;
};

/** References worded in a way that the description pattern doesn't find. */
function extraFields(kind: string, kinds: string[]): ReferenceField[] {
  switch (kind) {
    case "LLMClient": // "The Plugins to add to the LLMClient."
      return [
        {
          path: ["spec", "plugins"],
          kinds: kinds.filter((k) => k.endsWith("Plugin")),
        },
      ];
    case "Catalog": // "the name of a Plugin, e.g. a SqlPlugin or an ApiPlugin"
      return [
        {
          path: ["spec", "source", "plugin"],
          kinds: kinds.filter((k) => k.endsWith("Plugin")),
        },
      ];
    case "SqlPlugin": // "the name of an existing SqlConnector"
      return [{ path: ["spec", "connection"], kinds: ["SqlConnection"] }];
    default:
      return [];
  }
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The fields of a kind's schema that name other resources. A description that says "the name of
 * an existing ApiConnection", "the name of the Smarter Secret" or "the names of the Guardrails"
 * makes its field a reference to that kind. "first name of the User" and "the name of the
 * MCPClient's tool" are not, nor is a field that names the manifest's own kind, a read-only status
 * field, or metadata.
 */
export function referenceFields(
  kind: string,
  schema: JsonSchema,
  kinds: string[],
): ReferenceField[] {
  const alternation = [...kinds]
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join("|");
  if (!alternation) return extraFields(kind, kinds);
  const pattern = new RegExp(
    `(?<!(?:[Ff]irst|[Ll]ast) )\\bnames? of (?:an? |the |one or more )?(?:existing |Smarter |LLM )*(${alternation})(?:e?s)?\\b(?!'s)`,
  );
  const defs = (schema.$defs ?? {}) as Record<string, JsonSchema>;
  const fields = new Map<string, ReferenceField>();

  const walk = (node: unknown, path: string[], seen: Set<string>): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, path, seen);
      return;
    }
    const s = node as JsonSchema & Record<string, unknown>;
    if (typeof s.$ref === "string") {
      const name = s.$ref.replace(/^#\/\$defs\//, "");
      if (!seen.has(name)) walk(defs[name], path, new Set([...seen, name]));
    }
    const properties = s.properties as Record<string, JsonSchema> | undefined;
    for (const [key, value] of Object.entries(properties ?? {})) {
      const at = [...path, key];
      const description =
        typeof value.description === "string" ? value.description : "";
      const match = pattern.exec(description);
      if (match && match[1] !== kind)
        fields.set(at.join("."), { path: at, kinds: [match[1]] });
      walk(value, at, seen);
    }
    walk(s.items, [...path, "*"], seen);
    for (const key of ["anyOf", "allOf", "oneOf"]) walk(s[key], path, seen);
  };
  walk(schema, [], new Set());

  for (const field of extraFields(kind, kinds))
    fields.set(field.path.join("."), field);
  return [...fields.values()].filter(
    (f) => f.path[0] !== "status" && f.path[0] !== "metadata",
  );
}

/** A scalar's span without its quotes, so that a rename keeps them. */
function innerSpan(node: Scalar): Span | undefined {
  const range = node.range;
  if (!range) return undefined;
  const quoted =
    node.type === Scalar.QUOTE_DOUBLE || node.type === Scalar.QUOTE_SINGLE;
  return quoted
    ? { start: range[0] + 1, end: range[1] - 1 }
    : { start: range[0], end: range[1] };
}

/** The references of one manifest, given its kind's reference fields. */
export function manifestReferences(
  manifest: ManifestDocument,
  fields: ReferenceField[],
): Reference[] {
  const references: Reference[] = [];
  const add = (node: unknown, kinds: string[], path: PathSegment[]) => {
    if (!isScalar(node) || typeof node.value !== "string") return;
    const name = node.value.trim();
    const span = innerSpan(node);
    if (name && span) references.push({ kinds, name, span, path });
  };
  const visit = (
    node: unknown,
    rest: string[],
    kinds: string[],
    path: PathSegment[],
  ): void => {
    if (!rest.length) {
      // a field may hold one name, or a list of them.
      if (isSeq(node))
        node.items.forEach((item, i) => add(item, kinds, [...path, i]));
      else add(node, kinds, path);
      return;
    }
    const [segment, ...tail] = rest;
    if (segment === "*") {
      if (isSeq(node))
        node.items.forEach((item, i) => visit(item, tail, kinds, [...path, i]));
      return;
    }
    if (!isMap(node)) return;
    const pair = node.items.find(
      (item) => isScalar(item.key) && String(item.key.value) === segment,
    );
    if (pair) visit(pair.value, tail, kinds, [...path, segment]);
  };
  for (const field of fields)
    visit(manifest.doc.contents, field.path, field.kinds, []);
  return references.sort((a, b) => a.span.start - b.span.start);
}

/** The resource that a manifest defines: its kind and metadata.name. */
export function manifestDefinition(
  manifest: ManifestDocument,
): Definition | undefined {
  if (!manifest.isManifest || !manifest.kind) return undefined;
  const node = manifest.doc.getIn(["metadata", "name"], true) as
    | Node
    | undefined;
  if (!isScalar(node) || typeof node.value !== "string") return undefined;
  const span = innerSpan(node);
  const name = node.value.trim();
  if (!span || !name) return undefined;
  return { kind: manifest.kind, name, span, manifestSpan: manifest.span };
}

/** What a file holds: the resources it defines, and the names it refers to. */
export type FileIndex = { definitions: Definition[]; references: Reference[] };

/** Index a file's manifests. `fieldsFor` gives each kind's reference fields. */
export function indexText(
  text: string,
  fieldsFor: (kind: string) => ReferenceField[] | undefined,
): FileIndex {
  const definitions: Definition[] = [];
  const references: Reference[] = [];
  for (const manifest of parseManifests(text)) {
    if (!manifest.isManifest || !manifest.kind) continue;
    const definition = manifestDefinition(manifest);
    if (definition) definitions.push(definition);
    references.push(
      ...manifestReferences(manifest, fieldsFor(manifest.kind) ?? []),
    );
  }
  return { definitions, references };
}

/** The names that a reference resolves to, or what is at an offset of a file. */
export type Located<T> = { uri: string; item: T };

/** The manifests of a workspace, by file: what each defines and refers to. */
export class ReferenceIndex {
  private readonly files = new Map<string, FileIndex>();

  set(uri: string, index: FileIndex): void {
    if (index.definitions.length || index.references.length)
      this.files.set(uri, index);
    else this.files.delete(uri);
  }

  delete(uri: string): void {
    this.files.delete(uri);
  }

  get(uri: string): FileIndex | undefined {
    return this.files.get(uri);
  }

  /** The manifests that define a resource of one of the kinds, with the name. */
  definitions(kinds: string[], name: string): Located<Definition>[] {
    const found: Located<Definition>[] = [];
    for (const [uri, index] of this.files)
      for (const item of index.definitions)
        if (kinds.includes(item.kind) && item.name === name)
          found.push({ uri, item });
    return found;
  }

  /** The references to a resource. */
  references(kind: string, name: string): Located<Reference>[] {
    const found: Located<Reference>[] = [];
    for (const [uri, index] of this.files)
      for (const item of index.references)
        if (item.kinds.includes(kind) && item.name === name)
          found.push({ uri, item });
    return found;
  }

  /** The definition or reference whose name is at an offset of a file. */
  at(
    uri: string,
    offset: number,
  ):
    | { type: "definition"; item: Definition }
    | { type: "reference"; item: Reference }
    | undefined {
    const index = this.files.get(uri);
    if (!index) return undefined;
    const inside = (span: Span) => offset >= span.start && offset <= span.end;
    const definition = index.definitions.find((d) => inside(d.span));
    if (definition) return { type: "definition", item: definition };
    const reference = index.references.find((r) => inside(r.span));
    return reference ? { type: "reference", item: reference } : undefined;
  }
}

/** How to name a reference's kinds in a message: "Secret", or "ApiPlugin, SqlPlugin or ...". */
export function kindsLabel(kinds: string[]): string {
  if (kinds.length <= 1) return kinds[0] ?? "resource";
  return `${kinds.slice(0, -1).join(", ")} or ${kinds[kinds.length - 1]}`;
}
