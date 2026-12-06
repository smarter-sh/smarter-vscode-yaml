import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { alignKeys, changeSummary, manifestChanges } from "../core/compare";
import { parseManifests } from "../core/yamlDoc";
import { exampleOf } from "./helpers";

const LOCAL = `apiVersion: smarter.sh/v1
kind: Budget
metadata:
  name: b
  description: new words
  version: 1.0.0
  tags: [a, b]
spec:
  config:
    period: month
    expires: 2026-12-31
`;

const REMOTE = {
  apiVersion: "smarter.sh/v1",
  kind: "Budget",
  metadata: {
    name: "b",
    description: "old words",
    version: "1.0.0",
    tags: ["a"],
    annotations: [{ "smarter.sh/x": "y" }],
  },
  spec: { config: { expires: "2026-12-31", unit: "usd" } },
  status: { created: "2026-01-01" },
};

const local = () => parseManifests(LOCAL)[0].value;

describe("manifestChanges", () => {
  it("lists changed, added and removed fields, in the manifest's order", () => {
    assert.deepEqual(manifestChanges(local(), REMOTE), [
      { path: "metadata.description", change: "changed" },
      { path: "metadata.tags", change: "changed" },
      { path: "metadata.annotations", change: "removed" },
      { path: "spec.config.period", change: "added" },
      { path: "spec.config.unit", change: "removed" },
    ]);
  });

  it("ignores the platform's status, and finds no change in an identical manifest", () => {
    const example = exampleOf("Secret");
    assert.deepEqual(
      manifestChanges(example, { ...example, status: { a: 1 } }),
      [],
    );
  });

  it("treats a null as a missing key, as Pydantic does", () => {
    assert.deepEqual(
      manifestChanges({ metadata: { a: null } }, { metadata: {} }),
      [],
    );
  });

  it("treats the platform's empty lists and mappings as missing keys", () => {
    assert.deepEqual(
      manifestChanges(
        { metadata: { name: "a" } },
        { metadata: { name: "a", tags: [], annotations: {} } },
      ),
      [],
    );
  });

  it("compares a masked secret by its visible end", () => {
    const remote = { spec: { config: { value: "********cret" } } };
    const local = (value: string) => ({ spec: { config: { value } } });
    assert.deepEqual(manifestChanges(local("not-a-real-secret"), remote), []);
    assert.deepEqual(manifestChanges(local("another-value"), remote), [
      { path: "spec.config.value", change: "changed" },
    ]);
  });

  it("compares a YAML 1.1 date with the platform's ISO date", () => {
    const value = parseManifests("a: 2026-12-31\n")[0].value;
    assert.deepEqual(manifestChanges(value, { a: "2026-12-31" }), []);
  });
});

describe("alignKeys", () => {
  it("orders the platform's keys like the manifest's, and puts its own keys last", () => {
    const aligned = alignKeys(
      { spec: { b: 1, a: 2 }, kind: "K", extra: true },
      { kind: "K", spec: { a: 0, b: 0 } },
    );
    assert.deepEqual(
      JSON.stringify(aligned),
      '{"kind":"K","spec":{"a":2,"b":1},"extra":true}',
    );
  });

  it("aligns the mappings in a list item by item", () => {
    const aligned = alignKeys([{ y: 1, x: 2 }], [{ x: 0, y: 0 }]);
    assert.equal(JSON.stringify(aligned), '[{"x":2,"y":1}]');
  });
});

describe("changeSummary", () => {
  it("lists the changes, and counts the platform's extra fields", () => {
    const summary = changeSummary(manifestChanges(local(), REMOTE));
    assert.equal(
      summary,
      [
        "~ metadata.description",
        "~ metadata.tags",
        "+ spec.config.period",
        "2 field(s) set on the platform aren't in the manifest (often defaults).",
      ].join("\n"),
    );
  });

  it("stops at its limit", () => {
    const changes = Array.from({ length: 5 }, (_, i) => ({
      path: `k${i}`,
      change: "added" as const,
    }));
    assert.equal(changeSummary(changes, 2), "+ k0\n+ k1\n... and 3 more");
  });
});
