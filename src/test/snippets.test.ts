import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { exampleAt, exampleSuggestions, plainText } from "../core/snippets";
import { isRecord, parseManifests, PathSegment } from "../core/yamlDoc";
import { exampleOf, KINDS } from "./helpers";

const keyContext = (parentPath: PathSegment[]) => ({
  position: "key" as const,
  parentPath,
  prefix: "",
  indent: 0,
});

/** Parse YAML text as the platform does. */
const parse = (text: string): unknown => parseManifests(text)[0]?.value;

/** Every path of a value whose value is a non-empty mapping or list. */
function blockPaths(value: unknown, path: PathSegment[] = []): PathSegment[][] {
  const paths: PathSegment[][] = [];
  if (Array.isArray(value)) {
    if (value.length) paths.push(path);
    value.forEach((item, i) => paths.push(...blockPaths(item, [...path, i])));
  } else if (isRecord(value)) {
    if (Object.keys(value).length) paths.push(path);
    for (const [k, v] of Object.entries(value))
      paths.push(...blockPaths(v, [...path, k]));
  }
  return paths;
}

describe("exampleSuggestions", () => {
  it("inserts each block of every example exactly as the example has it", () => {
    let checked = 0;
    for (const kind of KINDS) {
      const example = exampleOf(kind);
      for (const path of blockPaths(example)) {
        const key = path[path.length - 1];
        if (typeof key !== "string" || key === "status" || path[0] === "status")
          continue;
        const parentPath = path.slice(0, -1);
        const found = exampleSuggestions(
          example,
          kind,
          keyContext(parentPath),
          ["apiVersion"],
        ).find((s) => s.label === `${key} (example)`);
        assert.ok(found, `${kind} ${path.join(".")}`);
        assert.deepEqual(
          parse(plainText(found.insertText)),
          { [key]: exampleAt(example, path) },
          `${kind} ${path.join(".")}`,
        );
        checked++;
      }
    }
    assert.ok(checked > 100, `${checked} blocks`);
  });

  it("inserts a new item of a list of mappings after its dash", () => {
    const example = exampleOf("ApiPlugin");
    const path = ["spec", "apiData", "parameters", 2];
    const [item] = exampleSuggestions(
      example,
      "ApiPlugin",
      keyContext(path),
      [],
    );
    assert.equal(item.label, "parameters item (example)");
    assert.deepEqual(parse(`- ${plainText(item.insertText)}`), [
      exampleAt(example, path),
    ]);
    // a tab stop on each value, starting at 1.
    assert.match(item.insertText, /^\w+: \$\{1/);
  });

  it("offers only the blocks that the mapping doesn't have yet", () => {
    const labels = exampleSuggestions(
      exampleOf("ApiPlugin"),
      "ApiPlugin",
      keyContext(["spec"]),
      ["apiData"],
    ).map((s) => s.label);
    assert.ok(!labels.includes("apiData (example)"));
    assert.ok(labels.includes("prompt (example)"), labels.join(", "));
  });

  it("offers nothing for a value, or without an example", () => {
    assert.deepEqual(
      exampleSuggestions(
        exampleOf("Secret"),
        "Secret",
        { position: "value", path: ["kind"], prefix: "" },
        [],
      ),
      [],
    );
    assert.deepEqual(
      exampleSuggestions(undefined, "X", keyContext([]), []),
      [],
    );
  });
});

describe("plainText", () => {
  it("replaces tab stops with their defaults, and unescapes", () => {
    assert.equal(
      plainText("a: ${1:x}\nb: ${2}\nc: ${3:\\$5 \\}}$0"),
      "a: x\nb: \nc: $5 }",
    );
  });
});
