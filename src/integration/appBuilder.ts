/**
 * App Builder's sidebar, against a stand-in for a platform. The webview's page can't be read from here, but
 * its requests can: when Smarter Chat asks for its configuration, the page has rendered, under its content
 * security policy, and its request has passed through the extension.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";

import { FolderConnection } from "../appBuilder/folder";
import { FakePlatform, PROJECT_ID, SESSION_KEY } from "./fakePlatform";

type Test = (name: string, run: () => Promise<void>) => void;
type WaitFor = <T>(
  what: string,
  probe: () => T | undefined,
  timeout?: number,
) => Promise<T>;

const KEY = "Token placeholder-key-of-the-tests";

/** A stand-in for the smarter cli, which says what the real one does, and records how it was started. */
const CLI = `#!/usr/bin/env node
const fs = require("fs");
const [, , ...parameters] = process.argv;
const say = (event) => console.log(JSON.stringify(event));
if (parameters.includes("--yes") || !fs.readdirSync(parameters[2]).length) {
  const { SMARTER_API_KEY, SMARTER_BASE_URL, ELECTRON_RUN_AS_NODE } = process.env;
  fs.writeFileSync(__filename + ".json", JSON.stringify({ parameters, SMARTER_API_KEY, SMARTER_BASE_URL, ELECTRON_RUN_AS_NODE }));
  say({ event: "connecting", message: "Connecting" });
  say({ event: "connected", message: "Connected." });
  process.stdin.resume().on("end", () => { fs.writeFileSync(__filename + ".ended", ""); process.exit(0); });
} else {
  say({ event: "failed", message: "It belongs to another project." });
  process.exit(1);
}
`;

export function appBuilderTests(test: Test, waitFor: WaitFor): void {
  const configuration = () => vscode.workspace.getConfiguration("smarterYaml");

  test("shows an App Builder project, and sends its chat's requests", async () => {
    const platform = new FakePlatform();
    const url = await platform.start();
    try {
      await configuration().update("rootUrl", url, true);
      await vscode.commands.executeCommand("smarter.openAppBuilder");
      const list = await waitFor("the list of projects", () =>
        platform.requests("GET /api/v1/app-builder/").at(0),
      );
      assert.equal(list.authorization, KEY);

      const extension = vscode.extensions.getExtension(
        "Querium.smarter-manifest",
      )!;
      assert.ok(extension.isActive);
      // the same path as a click on a project, without the page.
      const input = vscode.window.showInputBox;
      Object.assign(vscode.window, {
        showInputBox: () => Promise.resolve("Clinic"),
      });
      try {
        await vscode.commands.executeCommand("smarter.appBuilder.newApp");
      } finally {
        Object.assign(vscode.window, { showInputBox: input });
      }
      const configured = await waitFor(
        "the chat's configuration",
        () =>
          platform.requests("POST /api/v1/llm-clients/rMTIzx/config/").at(0),
        30000,
      );
      assert.equal(configured.authorization, KEY);
      assert.match(configured.body, new RegExp(SESSION_KEY));

      const route = `GET /api/v1/app-builder/${PROJECT_ID}/`;
      await waitFor("the project's events", () =>
        platform
          .requests(`GET /api/v1/app-builder/${PROJECT_ID}/events/`)
          .at(0),
      );
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const before = platform.requests(route).length;
      platform.send({ kind: "files", status: "changed", fileId: 1 });
      await waitFor(
        "the project after an event",
        () => platform.requests(route).length > before || undefined,
        3000,
      );
    } finally {
      await configuration().update("rootUrl", undefined, true);
      platform.stop();
    }
  });

  test("connects a folder with the smarter cli", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "smarter-cli-"));
    const folder = mkdtempSync(path.join(tmpdir(), "smarter-app-"));
    const cli = path.join(home, "smarter");
    writeFileSync(cli, CLI);
    chmodSync(cli, 0o755);
    const connection = new FolderConnection();
    const target = {
      path: folder,
      projectId: PROJECT_ID,
      rootUrl: "http://127.0.0.1:1",
      apiKey: "secret-key",
    };
    const state = (wanted: string) =>
      waitFor(wanted, () =>
        connection.state.state === wanted ? connection.state : undefined,
      );
    try {
      await configuration().update("cliPath", cli, true);
      connection.connect(target);
      await state("connected");
      const started = JSON.parse(readFileSync(`${cli}.json`, "utf8")) as Record<
        string,
        unknown
      >;
      assert.equal(started.SMARTER_API_KEY, "secret-key");
      assert.equal(started.SMARTER_BASE_URL, target.rootUrl);
      assert.equal(started.ELECTRON_RUN_AS_NODE, undefined);
      assert.ok(!JSON.stringify(started.parameters).includes("secret-key"));
      connection.disconnect();
      await waitFor("the cli's end", () => {
        try {
          readFileSync(`${cli}.ended`);
          return true;
        } catch {
          return undefined;
        }
      });

      writeFileSync(path.join(folder, "a.md"), "a");
      connection.connect(target);
      assert.equal(
        (await state("failed")).message,
        "It belongs to another project.",
      );

      await configuration().update("cliPath", path.join(home, "none"), true);
      connection.connect(target);
      const missing = await waitFor("a cli that isn't installed", () =>
        connection.state.needsCli ? connection.state : undefined,
      );
      assert.match(missing.message ?? "", /isn't installed/);
    } finally {
      connection.dispose();
      await configuration().update("cliPath", undefined, true);
    }
  });
}
