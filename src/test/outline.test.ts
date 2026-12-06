import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { foldingSpans, outline, OutlineSymbol } from "../core/outline";
import { KINDS, exampleYaml } from "./helpers";

const TEXT = `apiVersion: smarter.sh/v1
kind: ApiPlugin
metadata:
  name: weather
  description: The weather, anywhere in the world, for the next ten days or so.
spec:
  connection: weather_api
  apiData:
    parameters:
      - name: city
        type: string
      - name: days
        type: integer
    headers: []
  enabled: true
---
apiVersion: smarter.sh/v1
kind: Secret
metadata:
  name: weather_key
---
just: yaml
`;

/** A symbol tree as nested [name, detail, type, children] tuples, for comparison. */
function shape(symbols: OutlineSymbol[]): unknown[] {
  return symbols.map((s) =>
    s.children.length
      ? [s.name, s.detail, s.type, shape(s.children)]
      : [s.name, s.detail, s.type],
  );
}

describe("outline", () => {
  it("shows each manifest by its name and kind, with its keys below", () => {
    const symbols = outline(TEXT);
    assert.deepEqual(shape(symbols), [
      [
        "weather",
        "ApiPlugin",
        "manifest",
        [
          ["apiVersion", "smarter.sh/v1", "string"],
          ["kind", "ApiPlugin", "string"],
          [
            "metadata",
            "",
            "mapping",
            [
              ["name", "weather", "string"],
              [
                "description",
                "The weather, anywhere in the world, for…",
                "string",
              ],
            ],
          ],
          [
            "spec",
            "",
            "mapping",
            [
              ["connection", "weather_api", "string"],
              [
                "apiData",
                "",
                "mapping",
                [
                  [
                    "parameters",
                    "2 item(s)",
                    "list",
                    [
                      [
                        "city",
                        "",
                        "mapping",
                        [
                          ["name", "city", "string"],
                          ["type", "string", "string"],
                        ],
                      ],
                      [
                        "days",
                        "",
                        "mapping",
                        [
                          ["name", "days", "string"],
                          ["type", "integer", "string"],
                        ],
                      ],
                    ],
                  ],
                  ["headers", "0 item(s)", "list"],
                ],
              ],
              ["enabled", "true", "boolean"],
            ],
          ],
        ],
      ],
      [
        "weather_key",
        "Secret",
        "manifest",
        [
          ["apiVersion", "smarter.sh/v1", "string"],
          ["kind", "Secret", "string"],
          ["metadata", "", "mapping", [["name", "weather_key", "string"]]],
        ],
      ],
    ]);
  });

  it("selects a manifest's name, and a key", () => {
    const [weather] = outline(TEXT);
    assert.equal(
      TEXT.slice(weather.selection.start, weather.selection.end),
      "weather",
    );
    const spec = weather.children.find((c) => c.name === "spec")!;
    assert.equal(TEXT.slice(spec.selection.start, spec.selection.end), "spec");
    assert.ok(TEXT.slice(spec.span.start, spec.span.end).endsWith("true"));
  });

  it("outlines every example manifest", () => {
    for (const kind of KINDS) {
      const [symbol] = outline(exampleYaml(kind));
      assert.equal(symbol?.detail, kind, kind);
      assert.ok(symbol.children.length >= 3, kind);
    }
  });

  it("names a manifest without a name", () => {
    assert.equal(
      outline("apiVersion: smarter.sh/v1\nkind: Secret\n")[0].name,
      "(no name)",
    );
  });
});

describe("foldingSpans", () => {
  it("folds each manifest of a file, and each mapping and list", () => {
    const folded = foldingSpans(TEXT).map(
      (s) => TEXT.slice(s.start, s.end).split("\n")[0],
    );
    assert.deepEqual(folded, [
      "apiVersion: smarter.sh/v1",
      "metadata:",
      "spec:",
      "apiData:",
      "parameters:",
      "name: city",
      "name: days",
      "headers: []",
      "apiVersion: smarter.sh/v1",
      "metadata:",
      "just: yaml",
    ]);
  });
});
