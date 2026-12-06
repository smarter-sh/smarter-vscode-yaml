/**
 * A manifest's outline, for the Outline view, breadcrumbs and Go to Symbol, and its folding ranges.
 * Both come from the parsed YAML, so a file of several manifests shows each one by its kind and name.
 */
import { isMap, isPair, isScalar, isSeq, Node } from "yaml";

import { isRecord, parseManifests, Span } from "./yamlDoc";

export type SymbolType =
  | "manifest"
  | "mapping"
  | "list"
  | "string"
  | "number"
  | "boolean"
  | "null";

export type OutlineSymbol = {
  name: string;
  /** A short description, shown beside the name: a scalar's value, or a manifest's kind. */
  detail: string;
  type: SymbolType;
  /** The whole symbol: a key and its value, or a manifest. */
  span: Span;
  /** What to select when the symbol is picked: its key, or the manifest's name. */
  selection: Span;
  children: OutlineSymbol[];
};

const DETAIL_LENGTH = 40;

function spanOf(node: unknown): Span | undefined {
  const range = (node as Node | null | undefined)?.range;
  return range ? { start: range[0], end: range[1] } : undefined;
}

/** A span without its trailing whitespace: a block mapping's or list's range ends after its newline. */
function trimmed(text: string, span: Span): Span {
  let end = span.end;
  while (end > span.start && /\s/.test(text[end - 1])) end--;
  return { start: span.start, end };
}

function trimAll(text: string, symbols: OutlineSymbol[]): OutlineSymbol[] {
  return symbols.map((s) => ({
    ...s,
    span: trimmed(text, s.span),
    selection: trimmed(text, s.selection),
    children: trimAll(text, s.children),
  }));
}

function scalarType(value: unknown): SymbolType {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return "string";
}

function shorten(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > DETAIL_LENGTH
    ? `${line.slice(0, DETAIL_LENGTH - 1)}…`
    : line;
}

/** The symbols of a node's children: a mapping's keys, or a list's items. */
function childrenOf(node: unknown): OutlineSymbol[] {
  const symbols: OutlineSymbol[] = [];
  if (isMap(node)) {
    for (const pair of node.items) {
      if (!isPair(pair) || !isScalar(pair.key)) continue;
      const keySpan = spanOf(pair.key);
      if (!keySpan) continue;
      const valueSpan = spanOf(pair.value);
      symbols.push(
        symbolOf(
          String(pair.key.value),
          pair.value,
          { start: keySpan.start, end: valueSpan?.end ?? keySpan.end },
          keySpan,
        ),
      );
    }
  } else if (isSeq(node)) {
    node.items.forEach((item, i) => {
      const span = spanOf(item);
      if (!span) return;
      // an item is named by its name key, e.g. a parameter's, or by its value, if it is a scalar.
      const named =
        isMap(item) && isScalar(item.get("name", true))
          ? String((item.get("name", true) as { value: unknown }).value)
          : isScalar(item)
            ? shorten(String(item.value))
            : `[${i}]`;
      symbols.push(symbolOf(named, item, span, span));
    });
  }
  return symbols;
}

function symbolOf(
  name: string,
  value: unknown,
  span: Span,
  selection: Span,
): OutlineSymbol {
  if (isMap(value) || isSeq(value)) {
    const children = childrenOf(value);
    return {
      name,
      detail: isSeq(value) ? `${value.items.length} item(s)` : "",
      type: isSeq(value) ? "list" : "mapping",
      span,
      selection,
      children,
    };
  }
  const scalar = isScalar(value) ? value.value : null;
  return {
    name,
    detail:
      scalar === null || scalar === undefined ? "" : shorten(String(scalar)),
    type: scalarType(scalar),
    span,
    selection,
    children: [],
  };
}

/** The outline of a file: one symbol per manifest, named by its metadata.name, with its keys below. */
export function outline(text: string): OutlineSymbol[] {
  const symbols: OutlineSymbol[] = [];
  for (const manifest of parseManifests(text)) {
    if (!manifest.isManifest) continue;
    const contents = manifest.doc.contents;
    const span = spanOf(contents);
    if (!span) continue;
    const metadata =
      isRecord(manifest.value) && isRecord(manifest.value.metadata)
        ? manifest.value.metadata
        : undefined;
    const name =
      typeof metadata?.name === "string" && metadata.name.trim()
        ? metadata.name.trim()
        : "(no name)";
    const nameNode = manifest.doc.getIn(["metadata", "name"], true);
    symbols.push({
      name,
      detail: manifest.kind ?? "",
      type: "manifest",
      span,
      selection: spanOf(nameNode) ?? { start: span.start, end: span.start },
      children: childrenOf(contents),
    });
  }
  return trimAll(text, symbols);
}

/**
 * The folding ranges of a file, as spans: each manifest, and each mapping or list that spans
 * several lines. The caller drops those that end on the line they start on.
 */
export function foldingSpans(text: string): Span[] {
  const spans: Span[] = [];
  const visit = (node: unknown) => {
    if (isMap(node)) {
      for (const pair of node.items) {
        if (!isPair(pair)) continue;
        const key = spanOf(pair.key);
        const value = spanOf(pair.value);
        if (key && value && (isMap(pair.value) || isSeq(pair.value)))
          spans.push({ start: key.start, end: value.end });
        visit(pair.value);
      }
    } else if (isSeq(node)) {
      for (const item of node.items) {
        const span = spanOf(item);
        if (span && (isMap(item) || isSeq(item))) spans.push(span);
        visit(item);
      }
    }
  };
  const manifests = parseManifests(text);
  for (const manifest of manifests) {
    if (manifests.length > 1) {
      const span = spanOf(manifest.doc.contents);
      if (span) spans.push(span);
    }
    visit(manifest.doc.contents);
  }
  return spans.map((span) => trimmed(text, span));
}
