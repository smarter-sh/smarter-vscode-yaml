import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CliGet, CliResource } from "../core/api";
import { isResourceRef, kindRows, resourceRows } from "../core/resources";

const resource = (kind: string, deployable = false): CliResource => ({
  APIKind: kind,
  Singular: kind,
  Plural: `${kind}s`,
  Display: kind,
  DisplayPlural: `${kind} things`,
  Deployable: deployable,
});

const listing = (items: Array<Record<string, unknown>>): CliGet =>
  ({
    apiVersion: "smarter.sh/v1",
    kind: "X",
    name: null,
    kwargs: {},
    metadata: { count: items.length },
    data: { titles: [], items },
  }) as unknown as CliGet;

describe("kindRows", () => {
  it("sorts the kinds, with their plural and whether they deploy", () => {
    assert.deepEqual(
      kindRows([resource("Secret"), resource("LLMClient", true)]),
      [
        { kind: "LLMClient", plural: "LLMClient things", deployable: true },
        { kind: "Secret", plural: "Secret things", deployable: false },
      ],
    );
  });
});

describe("resourceRows", () => {
  it("reads only the well-known fields, and never a secret's value", () => {
    const { rows, unnamed } = resourceRows(
      "Secret",
      listing([
        {
          id: 1,
          name: "b_key",
          description: " The key. ",
          updatedAt: "2026-10-19T16:03:29Z",
          encryptedValue: "Z0FB...",
        },
        { name: "a_key", deployed: true },
        { id: 3 },
      ]),
    );
    assert.deepEqual(rows, [
      {
        kind: "Secret",
        name: "a_key",
        description: undefined,
        deployed: true,
        updatedAt: undefined,
      },
      {
        kind: "Secret",
        name: "b_key",
        description: "The key.",
        deployed: undefined,
        updatedAt: "2026-10-19T16:03:29Z",
      },
    ]);
    assert.ok(!JSON.stringify(rows).includes("Z0FB"));
    assert.equal(unnamed, 1);
  });

  it("names a Provider by its metadata, and a User by its username", () => {
    const { rows } = resourceRows(
      "X",
      listing([
        { metadata: { name: "openai", description: "OpenAI" }, spec: {} },
        { username: "admin", email: "not@shown" },
      ]),
    );
    assert.deepEqual(
      rows.map((r) => [r.name, r.description]),
      [
        ["admin", undefined],
        ["openai", "OpenAI"],
      ],
    );
  });
});

describe("isResourceRef", () => {
  it("accepts a kind and a name, and nothing else", () => {
    assert.ok(isResourceRef({ kind: "Secret", name: "a", extra: 1 }));
    assert.ok(!isResourceRef({ kind: "Secret" }));
    assert.ok(!isResourceRef("Secret/a"));
    assert.ok(!isResourceRef(null));
  });
});
