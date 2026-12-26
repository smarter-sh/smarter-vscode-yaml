/**
 * Integration tests, run inside VS Code by @vscode/test-electron (npm run test:integration):
 * activation, diagnostics, completion, hover, quick fixes and commands, with the bundled schemas.
 */
import assert from "node:assert/strict";
import * as vscode from "vscode";

import { appBuilderTests } from "./appBuilder";

const MANIFEST = `apiVersion: smarter.sh/v1
kind: Budget
metadata:
  name: example_budget
  descripton: a typo
  version: 1.0.0
spec:
  config:
    period: fortnight
`;

async function waitFor<T>(
  what: string,
  probe: () => T | undefined,
  timeout = 10000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = probe();
    if (value !== undefined) return value;
    if (Date.now() - start > timeout)
      throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const tests: Array<[string, () => Promise<void>]> = [];
function test(name: string, run: () => Promise<void>) {
  tests.push([name, run]);
}

let document: vscode.TextDocument;

test("activates on a YAML file and registers its commands", async () => {
  await vscode.workspace
    .getConfiguration("smarterYaml")
    .update("schemaSource", "bundled", true);
  document = await vscode.workspace.openTextDocument({
    language: "yaml",
    content: MANIFEST,
  });
  await vscode.window.showTextDocument(document);
  const extension = vscode.extensions.getExtension("Querium.smarter-manifest");
  assert.ok(extension, "the extension is installed");
  await waitFor("activation", () => (extension.isActive ? true : undefined));
  const commands = await vscode.commands.getCommands(true);
  for (const command of [
    "smarter.newManifest",
    "smarter.apply",
    "smarter.compareWithPlatform",
    "smarter.validateOnServer",
    "smarter.setApiKey",
    "smarter.resources.open",
    "smarter.resources.refresh",
    "smarter.showLogs",
    "smarter.showStatus",
    "smarter.chat",
    "smarter.showJournal",
    "smarter.getStarted",
  ]) {
    assert.ok(commands.includes(command), command);
  }
});

test("reports schema problems at their exact positions", async () => {
  const diagnostics = await waitFor("diagnostics", () => {
    const list = vscode.languages
      .getDiagnostics(document.uri)
      .filter((d) => d.source === "smarter");
    return list.length >= 2 ? list : undefined;
  });
  const typo = diagnostics.find((d) => d.code === "unknown-key");
  assert.ok(typo, JSON.stringify(diagnostics));
  assert.equal(document.getText(typo.range), "descripton");
  const period = diagnostics.find((d) => d.code === "schema-enum");
  assert.ok(period);
  assert.equal(document.getText(period.range), "fortnight");
  assert.equal(period.severity, vscode.DiagnosticSeverity.Error);
});

test("offers quick fixes", async () => {
  const typo = vscode.languages
    .getDiagnostics(document.uri)
    .find((d) => d.code === "unknown-key")!;
  const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
    "vscode.executeCodeActionProvider",
    document.uri,
    typo.range,
    vscode.CodeActionKind.QuickFix.value,
  );
  const fix = actions.find((a) => a.title === "Change to 'description'");
  assert.ok(fix, actions.map((a) => a.title).join(", "));
  assert.ok(await vscode.workspace.applyEdit(fix.edit!));
  assert.match(document.getText(), /^ {2}description: a typo$/m);
});

test("completes the keys of the mapping at the cursor", async () => {
  const line = document.getText().split("\n").indexOf("    period: fortnight");
  const position = new vscode.Position(line + 1, 4);
  const editor = vscode.window.activeTextEditor!;
  await editor.edit((e) =>
    e.insert(new vscode.Position(line + 1, 0), "    \n"),
  );
  const list = await vscode.commands.executeCommand<vscode.CompletionList>(
    "vscode.executeCompletionItemProvider",
    document.uri,
    position,
  );
  const labels = list.items.map((item) =>
    typeof item.label === "string" ? item.label : item.label.label,
  );
  for (const key of ["unit", "action"])
    assert.ok(labels.includes(key), `${key} in ${labels.join(", ")}`);
  assert.ok(!labels.includes("period"), "period is already there");
});

test("documents a key on hover", async () => {
  const offset = document.getText().indexOf("period:");
  const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
    "vscode.executeHoverProvider",
    document.uri,
    document.positionAt(offset + 2),
  );
  const text = hovers
    .flatMap((h) => h.contents)
    .map((c) => (typeof c === "string" ? c : "value" in c ? c.value : ""))
    .join("\n");
  assert.match(text, /\*\*period\*\*/);
  assert.match(text, /spec\.config\.period/);
});

test("shows code lenses above the manifest", async () => {
  const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>(
    "vscode.executeCodeLensProvider",
    document.uri,
  );
  const commands = lenses.map((lens) => lens.command?.command);
  assert.ok(commands.includes("smarter.validateOnServer"));
  assert.ok(commands.includes("smarter.apply"));
  assert.ok(commands.includes("smarter.compareWithPlatform"));
});

test("outlines and folds the manifest", async () => {
  const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
    "vscode.executeDocumentSymbolProvider",
    document.uri,
  );
  const manifest = symbols.find((s) => s.name === "example_budget");
  assert.ok(manifest, symbols.map((s) => s.name).join(", "));
  assert.equal(manifest.detail, "Budget");
  assert.deepEqual(
    manifest.children.map((c) => c.name),
    ["apiVersion", "kind", "metadata", "spec"],
  );
  const ranges = await vscode.commands.executeCommand<vscode.FoldingRange[]>(
    "vscode.executeFoldingRangeProvider",
    document.uri,
  );
  const lines = document.getText().split("\n");
  assert.ok(
    ranges.some((r) => lines[r.start] === "metadata:"),
    JSON.stringify(ranges),
  );
});

test("inserts an example block, and a list item, indented as YAML", async () => {
  const text =
    "apiVersion: smarter.sh/v1\nkind: ApiPlugin\nmetadata:\n  name: weather\nspec:\n  apiData:\n    parameters:\n      - \n  \n";
  const plugin = await vscode.workspace.openTextDocument({
    language: "yaml",
    content: text,
  });
  const editor = await vscode.window.showTextDocument(plugin);
  const complete = async (position: vscode.Position, label: string) => {
    const list = await vscode.commands.executeCommand<vscode.CompletionList>(
      "vscode.executeCompletionItemProvider",
      plugin.uri,
      position,
    );
    const item = list.items.find(
      (i) => (typeof i.label === "string" ? i.label : i.label.label) === label,
    );
    assert.ok(
      item,
      `${label} in ${list.items.map((i) => String(typeof i.label === "string" ? i.label : i.label.label)).join(", ")}`,
    );
    assert.ok(item.insertText instanceof vscode.SnippetString);
    assert.ok(await editor.insertSnippet(item.insertText, position));
  };
  // a new parameter, after the dash.
  await complete(new vscode.Position(7, 8), "parameters item (example)");
  // the prompt block, in spec, on the line indented by two.
  const blank = plugin.getText().split("\n").lastIndexOf("  ");
  await complete(new vscode.Position(blank, 2), "prompt (example)");
  const { parse } = await import("yaml");
  const value = parse(plugin.getText()) as {
    spec: {
      apiData: { parameters: Array<Record<string, unknown>> };
      prompt: Record<string, unknown>;
    };
  };
  assert.equal(value.spec.apiData.parameters.length, 1);
  assert.equal(typeof value.spec.apiData.parameters[0].name, "string");
  assert.equal(typeof value.spec.apiData.parameters[0].type, "string");
  assert.equal(typeof value.spec.prompt.provider, "string");
});

test("offers a chat above an LLMClient", async () => {
  const client = await vscode.workspace.openTextDocument({
    language: "yaml",
    content:
      "apiVersion: smarter.sh/v1\nkind: LLMClient\nmetadata:\n  name: support\n",
  });
  const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>(
    "vscode.executeCodeLensProvider",
    client.uri,
  );
  assert.ok(lenses.some((lens) => lens.command?.command === "smarter.chat"));
  const budget = await vscode.commands.executeCommand<vscode.CodeLens[]>(
    "vscode.executeCodeLensProvider",
    document.uri,
  );
  assert.ok(!budget.some((lens) => lens.command?.command === "smarter.chat"));
});

test("contributes the Smarter Resources view", async () => {
  const extension = vscode.extensions.getExtension("Querium.smarter-manifest")!;
  const views = (
    extension.packageJSON as {
      contributes: { views: Record<string, Array<{ id: string }>> };
    }
  ).contributes.views;
  assert.ok(views.smarter.some((view) => view.id === "smarter.resources"));
  // refreshing must not prompt or throw, with or without an api key.
  await vscode.commands.executeCommand("smarter.resources.refresh");
});

test("links a reference to the manifest that defines it", async () => {
  // a platform that can't be reached, so that no test reads a real one.
  const config = vscode.workspace.getConfiguration("smarterYaml");
  await config.update("rootUrl", "http://127.0.0.1:9", true);
  try {
    const guardrail = await vscode.workspace.openTextDocument({
      language: "yaml",
      content:
        "apiVersion: smarter.sh/v1\nkind: Guardrail\nmetadata:\n  name: pii_check\n",
    });
    const client = await vscode.workspace.openTextDocument({
      language: "yaml",
      content:
        "apiVersion: smarter.sh/v1\nkind: LLMClient\nmetadata:\n  name: support\nspec:\n  guardrails:\n    - pii_check\n",
    });
    const at = client.positionAt(client.getText().lastIndexOf("pii_check") + 2);
    // the documents are indexed shortly after they open.
    const locations = await (async () => {
      for (let i = 0; i < 50; i++) {
        const found = await vscode.commands.executeCommand<
          Array<vscode.Location | vscode.LocationLink>
        >("vscode.executeDefinitionProvider", client.uri, at);
        if (found.length) return found;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return [];
    })();
    assert.equal(locations.length, 1);
    const location = locations[0];
    const uri = "uri" in location ? location.uri : location.targetUri;
    const range = "range" in location ? location.range : location.targetRange;
    assert.equal(uri.toString(), guardrail.uri.toString());
    assert.equal(guardrail.getText(range), "pii_check");

    const references = await vscode.commands.executeCommand<vscode.Location[]>(
      "vscode.executeReferenceProvider",
      guardrail.uri,
      range.start,
    );
    assert.deepEqual(
      references.map((r) => r.uri.toString()).sort(),
      [client.uri.toString(), guardrail.uri.toString()].sort(),
    );

    const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit>(
      "vscode.executeDocumentRenameProvider",
      guardrail.uri,
      range.start,
      "pii_guard",
    );
    assert.ok(await vscode.workspace.applyEdit(edit));
    assert.match(guardrail.getText(), /name: pii_guard$/m);
    assert.match(client.getText(), /- pii_guard$/m);
  } finally {
    await config.update("rootUrl", undefined, true);
  }
});

test("contributes a walkthrough, with a page for each step", async () => {
  const extension = vscode.extensions.getExtension("Querium.smarter-manifest")!;
  const json = extension.packageJSON as {
    contributes: {
      walkthroughs: Array<{
        id: string;
        steps: Array<{ id: string; media: { markdown: string } }>;
      }>;
    };
  };
  const walkthrough = json.contributes.walkthroughs.find(
    (w) => w.id === "smarter.gettingStarted",
  );
  assert.ok(walkthrough);
  assert.equal(walkthrough.steps.length, 7);
  for (const step of walkthrough.steps) {
    const page = vscode.Uri.joinPath(
      extension.extensionUri,
      step.media.markdown,
    );
    const bytes = await vscode.workspace.fs.readFile(page);
    assert.match(new TextDecoder().decode(bytes), /^# /, step.id);
  }
  await vscode.commands.executeCommand("smarter.getStarted");
});

test("offers tools to AI assistants", async () => {
  const names = vscode.lm.tools.map((tool) => tool.name);
  for (const name of [
    "smarter_validateManifest",
    "smarter_getKind",
    "smarter_listResources",
    "smarter_describeResource",
  ])
    assert.ok(names.includes(name), `${name} in ${names.join(", ")}`);
  const text = async (name: string, input: object) => {
    const output = await vscode.lm.invokeTool(name, {
      input,
      toolInvocationToken: undefined,
    });
    return output.content
      .map((part) =>
        part instanceof vscode.LanguageModelTextPart ? part.value : "",
      )
      .join("");
  };
  const report = await text("smarter_validateManifest", { manifest: MANIFEST });
  assert.match(report, /line 5, column 3: warning: Unknown key 'descripton'/);
  assert.match(report, /line 9, column \d+: error: .*\[schema-enum\]/);
  const kind = await text("smarter_getKind", { kind: "secret" });
  assert.match(kind, /^# Secret/);
  assert.match(kind, /kind: Secret/);
  assert.match(await text("smarter_getKind", {}), /- LLMClient/);
});

test("ignores YAML that isn't a manifest", async () => {
  const other = await vscode.workspace.openTextDocument({
    language: "yaml",
    content: "apiVersion: v1\nkind: Pod\nfoo: [\n",
  });
  await new Promise((resolve) => setTimeout(resolve, 800));
  assert.deepEqual(
    vscode.languages
      .getDiagnostics(other.uri)
      .filter((d) => d.source === "smarter"),
    [],
  );
});

appBuilderTests(test, waitFor);

export async function run(): Promise<void> {
  const failures: string[] = [];
  for (const [name, body] of tests) {
    try {
      await body();
      console.log(`  ✔ ${name}`);
    } catch (error) {
      console.log(
        `  ✖ ${name}\n    ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
      );
      failures.push(name);
    }
  }
  console.log(
    `${tests.length - failures.length} passed, ${failures.length} failed`,
  );
  if (failures.length)
    throw new Error(`${failures.length} integration test(s) failed`);
}
