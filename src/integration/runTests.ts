/**
 * Run the integration suite in VS Code, with this extension loaded from dist/. VS Code is
 * downloaded, unless VSCODE_EXECUTABLE_PATH names an installed one, e.g. on macOS
 * "/Applications/Visual Studio Code.app/Contents/MacOS/Code".
 */
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import * as path from "path";
import { runTests } from "@vscode/test-electron";

async function main(): Promise<void> {
  const root = path.resolve(__dirname, "../..");
  // a placeholder key for the tests' own platform on localhost, so that they never read the developer's.
  const config = path.join(
    mkdtempSync(path.join(tmpdir(), "smarter-")),
    "config.yaml",
  );
  writeFileSync(config, "local:\n  api_key: placeholder-key-of-the-tests\n");
  await runTests({
    extensionTestsEnv: { SMARTER_CONFIG_FILE: config },
    vscodeExecutablePath: process.env.VSCODE_EXECUTABLE_PATH || undefined,
    timeout: 120000,
    extensionDevelopmentPath: root,
    extensionTestsPath: path.resolve(__dirname, "suite.js"),
    launchArgs: [
      "--disable-extensions",
      "--disable-workspace-trust",
      "--skip-welcome",
      "--skip-release-notes",
    ],
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
