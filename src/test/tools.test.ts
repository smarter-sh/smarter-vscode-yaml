import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  kindReport,
  kindsReport,
  lineColumn,
  platformReport,
  problemsReport,
  resourcesReport,
} from "../core/tools";
import { validate } from "./helpers";

describe("tool reports", () => {
  it("counts lines and columns from 1", () => {
    assert.deepEqual(lineColumn("ab\ncd", 0), { line: 1, column: 1 });
    assert.deepEqual(lineColumn("ab\ncd", 4), { line: 2, column: 2 });
  });

  it("reports the schema's problems with their lines", async () => {
    const text =
      "apiVersion: smarter.sh/v1\nkind: Budget\nmetadata:\n  name: b\n  descripton: x\n  version: 1.0.0\nspec:\n  config:\n    period: fortnight\n";
    const report = problemsReport(text, await validate(text));
    assert.match(
      report,
      /^The manifest has 2 error\(s\) and 1 other problem\(s\)/,
    );
    // in the order of the text.
    assert.deepEqual(
      [...report.matchAll(/line (\d+)/g)].map((m) => Number(m[1])),
      [3, 5, 9],
    );
    assert.match(report, /line 5, column 3: warning: Unknown key 'descripton'/);
    assert.match(report, /line 9, column 13: error: .*\[schema-enum\]/);
    assert.match(problemsReport("x", []), /no problems/);
  });

  it("reports the platform's validation", () => {
    assert.match(
      platformReport("h", { valid: true, errors: [] }),
      /it is valid/,
    );
    assert.equal(
      platformReport("h", {
        valid: false,
        errors: [{ loc: ["spec", "a"], message: "Bad.", type: "missing" }],
      }),
      "h validated the manifest, as apply would, and found 1 error(s):\n- spec.a: Bad. [missing]",
    );
  });

  it("lists kinds and resources", () => {
    assert.equal(
      kindsReport([
        { kind: "Secret", description: "A secret." },
        { kind: "X" },
      ]),
      "Smarter manifests (apiVersion: smarter.sh/v1) have 2 kinds:\n- Secret: A secret.\n- X",
    );
    assert.equal(
      resourcesReport(
        "LLMClient",
        "h",
        [
          { kind: "LLMClient", name: "a", deployed: true },
          { kind: "LLMClient", name: "b", description: "B." },
        ],
        2,
      ),
      "h has 2 LLMClient resource(s), and 2 without a name:\n- a: deployed\n- b: B.",
    );
    assert.equal(resourcesReport("X", "h", [], 0), "h has no X resources.");
  });

  it("describes a kind, with its schema only when asked", () => {
    const base = {
      kind: "Secret",
      docsUrl: "https://d",
      exampleYaml: "a: 1\n",
    };
    assert.ok(!kindReport(base).includes("JSON Schema"));
    assert.match(kindReport(base), /```yaml\na: 1\n```/);
    assert.match(
      kindReport({ ...base, schema: { type: "object" } }),
      /"type":"object"/,
    );
  });
});
