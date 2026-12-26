/**
 * Smarter: a VS Code extension for Smarter's YAML manifests (SAM, the Smarter Application Manifest), and
 * for App Builder, which designs an app in a conversation. A YAML file whose apiVersion is smarter.sh/v1
 * is a manifest.
 */
import * as path from "path";
import * as vscode from "vscode";

import { AppBuilderView } from "./appBuilder/view";
import { SchemaStore } from "./core/schemaStore";
import { registerCommands } from "./commands";
import { ManifestDiagnostics } from "./diagnostics";
import { log } from "./log";
import { Platform } from "./platform";
import { registerPlatformCommands } from "./platformCommands";
import { PlatformDocuments, SCHEME } from "./platformDocuments";
import { ManifestReferences } from "./references";
import { ResourcesView } from "./resourcesView";
import {
  CompletionProvider,
  HoverProvider,
  ManifestCodeLensProvider,
  ManifestFoldingProvider,
  ManifestSymbolProvider,
  QuickFixProvider,
  SELECTOR,
} from "./providers";
import { settings } from "./settings";
import { registerTools } from "./tools";

export function activate(context: vscode.ExtensionContext): void {
  const version =
    (context.extension.packageJSON as { version?: string }).version ?? "0.0.0";
  const userAgent = `smarter-vscode-yaml/${version} vscode/${vscode.version}`;
  log.info(`Smarter ${version} is active. Platform: ${settings.rootUrl()}`);

  const platform = new Platform(context, userAgent);
  const schemas = new SchemaStore({
    bundledDir: path.join(context.extensionPath, "contract", "sam"),
    source: () => settings.schemaSource(),
    api: () => platform.publicApi(),
    log: (message) => log.info(message),
  });
  const diagnostics = new ManifestDiagnostics(schemas);
  const codeLenses = new ManifestCodeLensProvider(() => platform.host);
  const documents = new PlatformDocuments();
  const resources = new ResourcesView(platform);
  const references = new ManifestReferences(schemas, platform, documents);

  // the smarter.isManifest context key shows the manifest commands in menus.
  const updateActiveEditor = (editor = vscode.window.activeTextEditor) => {
    const isManifest =
      !!editor && ManifestDiagnostics.isManifest(editor.document);
    void vscode.commands.executeCommand(
      "setContext",
      "smarter.isManifest",
      isManifest,
    );
    platform.setVisible(isManifest);
  };

  context.subscriptions.push(
    { dispose: () => log.dispose() },
    platform,
    diagnostics,
    documents,
    resources,
    references,
    new AppBuilderView(context, platform, documents),
    vscode.languages.registerDefinitionProvider(SELECTOR, references),
    vscode.languages.registerReferenceProvider(SELECTOR, references),
    vscode.languages.registerRenameProvider(SELECTOR, references),
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, documents),
    vscode.languages.registerCompletionItemProvider(
      SELECTOR,
      new CompletionProvider(schemas),
      ":",
      " ",
      "-",
    ),
    vscode.languages.registerHoverProvider(
      SELECTOR,
      new HoverProvider(schemas),
    ),
    vscode.languages.registerCodeActionsProvider(
      SELECTOR,
      new QuickFixProvider(diagnostics),
      {
        providedCodeActionKinds: QuickFixProvider.kinds,
      },
    ),
    vscode.languages.registerCodeLensProvider(SELECTOR, codeLenses),
    vscode.languages.registerDocumentSymbolProvider(
      SELECTOR,
      new ManifestSymbolProvider(),
      { label: "Smarter" },
    ),
    vscode.languages.registerFoldingRangeProvider(
      SELECTOR,
      new ManifestFoldingProvider(),
    ),
    ...registerCommands({
      platform,
      schemas,
      diagnostics,
      documents,
      refresh: () => {
        codeLenses.refresh();
        resources.refresh();
        references.refreshPlatform();
      },
    }),

    ...registerPlatformCommands({ platform, documents }),
    ...registerTools({ platform, schemas }),

    vscode.workspace.onDidOpenTextDocument((document) => {
      diagnostics.schedule(document);
      if (ManifestDiagnostics.isManifest(document))
        references.changed(document);
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.contentChanges.length === 0) return;
      diagnostics.changed(event.document);
      references.changed(event.document);
      if (event.document === vscode.window.activeTextEditor?.document)
        updateActiveEditor();
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      diagnostics.clear(document.uri);
      references.closed(document);
    }),
    vscode.workspace.onDidSaveTextDocument(async (document) => {
      if (
        !settings.validateOnSave() ||
        !ManifestDiagnostics.isManifest(document)
      )
        return;
      const key = await platform.apiKey();
      if (!key) return; // validate on save never prompts: the command does.
      const api = await platform.api();
      if (!api) return;
      try {
        await diagnostics.validateOnPlatform(document, api);
      } catch (error) {
        log.warn(`Validation on save failed: ${String(error)}`);
      }
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) =>
      updateActiveEditor(editor),
    ),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("smarterYaml")) {
        schemas.clear();
        diagnostics.revalidateAll();
        codeLenses.refresh();
        references.reset();
      }
    }),
    platform.onDidChange(() => {
      log.info(`Platform: ${platform.rootUrl}`);
      void platform.refreshAccount();
      codeLenses.refresh();
      resources.refresh();
      references.refreshPlatform();
    }),
  );

  updateActiveEditor();
  diagnostics.revalidateAll();
  void platform.refreshAccount();
  void references.scanWorkspace();
}

export function deactivate(): void {
  // everything is disposed of by the extension context's subscriptions.
}
