/**
 * Snippets of multi-line YAML, from the kind's example manifest in the platform's contract: a key
 * with its whole block (e.g. an ApiPlugin's apiData), and a new item of a list of mappings (e.g. a
 * parameter). Each value is a tab stop, so the example is a form to fill in.
 */
import { scalarText, Suggestion } from "./completion";
import { CompletionContext, isRecord, PathSegment } from "./yamlDoc";

type Counter = { next: number };

/** Escape text for a snippet: $, } and \ are its syntax. */
function escape(text: string): string {
  return text.replace(/[$}\\]/g, "\\$&");
}

/** The example's value at a path of the manifest. A list's items are all like the example's first. */
export function exampleAt(example: unknown, path: PathSegment[]): unknown {
  let value = example;
  for (const segment of path) {
    if (typeof segment === "number") {
      if (!Array.isArray(value) || !value.length) return undefined;
      value = value[Math.min(segment, value.length - 1)];
    } else {
      if (!isRecord(value)) return undefined;
      value = value[segment];
    }
  }
  return value;
}

function isBlock(value: unknown): boolean {
  return (
    (Array.isArray(value) && value.length > 0) ||
    (isRecord(value) && Object.keys(value).length > 0)
  );
}

function scalarStop(value: unknown, counter: Counter): string {
  const n = counter.next++;
  return value === null || value === undefined
    ? `\${${n}}`
    : `\${${n}:${escape(scalarText(value))}}`;
}

/** The lines of a block's content: a mapping's pairs, or a list's items. */
function blockLines(value: unknown, counter: Counter): string[] {
  if (Array.isArray(value))
    return value.flatMap((item) => itemLines(item, counter));
  if (isRecord(value))
    return Object.entries(value).flatMap(([k, v]) => pairLines(k, v, counter));
  return [];
}

/** A key and its value, laid out as the platform's examples are: nested blocks indented by two. */
function pairLines(key: string, value: unknown, counter: Counter): string[] {
  const name = scalarText(key);
  if (isBlock(value))
    return [`${name}:`, ...blockLines(value, counter).map((l) => `  ${l}`)];
  if (Array.isArray(value)) return [`${name}: []`];
  if (isRecord(value)) return [`${name}: {\\}`]; // an escaped }, as snippets need.
  if (typeof value === "string" && value.includes("\n")) {
    // a multi-line string is a literal block, and one tab stop.
    const lines = value.replace(/\n$/, "").split("\n").map(escape);
    const n = counter.next++;
    lines[0] = `\${${n}:${lines[0]}`;
    lines[lines.length - 1] += "}";
    return [`${name}: |`, ...lines.map((l) => `  ${l}`)];
  }
  return [`${name}: ${scalarStop(value, counter)}`];
}

/** A list item: "- " before its first line, its other lines indented to match. */
function itemLines(item: unknown, counter: Counter): string[] {
  const lines = isBlock(item)
    ? blockLines(item, counter)
    : [
        Array.isArray(item)
          ? "[]"
          : isRecord(item)
            ? "{\\}"
            : scalarStop(item, counter),
      ];
  return lines.map((line, i) => (i === 0 ? `- ${line}` : `  ${line}`));
}

/** The last string segment of a path: the name of the list that an item is in. */
function listName(path: PathSegment[]): string {
  const name = [...path]
    .reverse()
    .find((s): s is string => typeof s === "string");
  return name ?? "item";
}

/**
 * The example snippets for a completion: for each key the mapping doesn't have yet whose example
 * value is a block, the key with that block; and in an empty item of a list of mappings, the
 * example's item.
 */
export function exampleSuggestions(
  example: unknown,
  kind: string,
  context: CompletionContext,
  existing: string[],
): Suggestion[] {
  if (context.position !== "key" || !example) return [];
  const path = context.parentPath;
  const parent = exampleAt(example, path);
  const suggestions: Suggestion[] = [];
  const source = `From the ${kind} example manifest.`;

  // a new item of a list: the cursor is after "- ", in an item with no keys yet.
  if (
    typeof path[path.length - 1] === "number" &&
    !existing.length &&
    isRecord(parent) &&
    Object.keys(parent).length
  ) {
    const counter: Counter = { next: 1 };
    const lines = blockLines(parent, counter);
    suggestions.push({
      label: `${listName(path)} item (example)`,
      kind: "snippet",
      // the item's other keys line up with its first, which follows "- ".
      insertText: lines.map((l, i) => (i === 0 ? l : `  ${l}`)).join("\n"),
      detail: source,
      documentation: codeBlock(lines),
      sortText: "2",
    });
  }

  if (!isRecord(parent) || (path.length === 0 && existing.length === 0))
    return suggestions;
  for (const [key, value] of Object.entries(parent)) {
    if (existing.includes(key) || key === "status" || !isBlock(value)) continue;
    const counter: Counter = { next: 1 };
    const lines = pairLines(key, value, counter);
    suggestions.push({
      label: `${key} (example)`,
      kind: "snippet",
      insertText: `${lines.join("\n")}\n$0`,
      detail: source,
      documentation: codeBlock(lines),
      sortText: `2${key}`,
    });
  }
  return suggestions;
}

/** The snippet's text without its tab stops, as Markdown, for the suggestion's documentation. */
function codeBlock(lines: string[]): string {
  return "```yaml\n" + plainText(lines.join("\n")) + "\n```";
}

/** A snippet's text as it is inserted, before anything is typed: tab stops replaced by their defaults. */
export function plainText(snippet: string): string {
  let out = "";
  for (let i = 0; i < snippet.length; i++) {
    const c = snippet[i];
    if (c === "\\" && i + 1 < snippet.length) {
      out += snippet[++i];
    } else if (c === "$" && snippet[i + 1] === "{") {
      i += 2;
      while (/\d/.test(snippet[i])) i++;
      if (snippet[i] === ":") continue; // the default follows, up to the closing }.
      // ${n}: an empty tab stop; i is at its }.
    } else if (c === "$" && /\d/.test(snippet[i + 1] ?? "")) {
      while (/\d/.test(snippet[i + 1] ?? "")) i++;
    } else if (c === "}") {
      // the end of a tab stop's default.
    } else {
      out += c;
    }
  }
  return out;
}
