/**
 * Links between manifests: go to definition, find references and rename for resource names, and a
 * warning for a name that no manifest in the workspace defines and the platform doesn't have.
 *
 * The workspace's manifests are indexed once, then kept current by a file watcher and by edits to
 * open documents. The platform's names are read with `get` only when there is an api key, never
 * with a prompt, and cached for a few minutes. Without them, nothing is reported: a name that isn't
 * in the workspace may well be on the platform.
 */
import * as vscode from "vscode";

import { SmarterApiError } from "./core/api";
import {
  Definition,
  indexText,
  kindsLabel,
  Reference,
  ReferenceField,
  referenceFields,
  ReferenceIndex,
} from "./core/references";
import { resourceRows } from "./core/resources";
import type { SchemaStore } from "./core/schemaStore";
import type { Span } from "./core/yamlDoc";
import { looksLikeManifest } from "./core/yamlDoc";
import { ManifestDiagnostics } from "./diagnostics";
import { log } from "./log";
import type { Platform } from "./platform";
import type { PlatformDocuments } from "./platformDocuments";
import { manifestYaml } from "./providers";
import { settings } from "./settings";

const YAML_GLOB = "**/*.{yaml,yml}";
const EXCLUDE_GLOB = "**/{node_modules,.git,.vscode-test,out,dist,venv}/**";
const MAX_FILES = 5000;
const MAX_FILE_BYTES = 1_000_000;
const PLATFORM_TTL_MS = 5 * 60 * 1000;
const CHECK_DELAY_MS = 500;

export const REFERENCE_CODE = "unknown-reference";

export class ManifestReferences
  implements
    vscode.DefinitionProvider,
    vscode.ReferenceProvider,
    vscode.RenameProvider,
    vscode.Disposable
{
  readonly diagnostics =
    vscode.languages.createDiagnosticCollection("smarter-references");
  private readonly index = new ReferenceIndex();
  private readonly fields = new Map<string, Promise<ReferenceField[]>>();
  private readonly platformNames = new Map<
    string,
    { at: number; names: Promise<Set<string> | undefined> }
  >();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly schemas: SchemaStore,
    private readonly platform: Platform,
    private readonly documents: PlatformDocuments,
  ) {
    const watcher = vscode.workspace.createFileSystemWatcher(YAML_GLOB);
    this.disposables.push(
      this.diagnostics,
      watcher,
      watcher.onDidCreate((uri) => void this.indexFile(uri)),
      watcher.onDidChange((uri) => void this.indexFile(uri)),
      watcher.onDidDelete((uri) => {
        this.index.delete(uri.toString());
        this.checkOpen();
      }),
    );
  }

  /** Index the workspace's manifests, then check the open ones. */
  async scanWorkspace(): Promise<void> {
    const uris = await vscode.workspace.findFiles(
      YAML_GLOB,
      EXCLUDE_GLOB,
      MAX_FILES,
    );
    await Promise.all(uris.map((uri) => this.indexFile(uri)));
    log.info(`Indexed the manifests of ${uris.length} YAML file(s).`);
    this.checkOpen();
  }

  /** Forget the schemas' reference fields and the platform's names, e.g. after a settings change. */
  reset(): void {
    this.fields.clear();
    this.platformNames.clear();
    void this.scanWorkspace();
  }

  /** Forget the platform's names, e.g. after an apply or a delete, and check again. */
  refreshPlatform(): void {
    this.platformNames.clear();
    this.checkOpen();
  }

  /** Re-index an open document after an edit, and check it after a pause. */
  changed(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        void this.update(document).then(() => this.check(document));
      }, CHECK_DELAY_MS),
    );
  }

  closed(document: vscode.TextDocument): void {
    this.diagnostics.delete(document.uri);
    // the file on disk is what the workspace has now.
    if (document.uri.scheme === "file") void this.indexFile(document.uri);
    else this.index.delete(document.uri.toString());
  }

  private fieldsFor(kind: string): Promise<ReferenceField[]> {
    let fields = this.fields.get(kind);
    if (!fields) {
      fields = (async () => {
        const schema = await this.schemas.schema(kind);
        return schema
          ? referenceFields(kind, schema, await this.schemas.kinds())
          : [];
      })().catch(() => []);
      this.fields.set(kind, fields);
    }
    return fields;
  }

  private async indexText(uri: vscode.Uri, text: string): Promise<void> {
    if (!looksLikeManifest(text)) {
      this.index.delete(uri.toString());
      return;
    }
    const kinds = new Set(
      [...text.matchAll(/^kind:\s*["']?([\w-]+)/gm)].map((m) => m[1]),
    );
    const resolved = new Map<string, ReferenceField[]>();
    await Promise.all(
      [...kinds].map(async (k) => resolved.set(k, await this.fieldsFor(k))),
    );
    this.index.set(
      uri.toString(),
      indexText(text, (k) => resolved.get(k)),
    );
  }

  private async indexFile(uri: vscode.Uri): Promise<void> {
    // an open document is indexed from its editor, which may have unsaved changes.
    const open = vscode.workspace.textDocuments.find(
      (d) => d.uri.toString() === uri.toString(),
    );
    if (open && !open.isClosed) return this.update(open);
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > MAX_FILE_BYTES) return;
      const bytes = await vscode.workspace.fs.readFile(uri);
      await this.indexText(uri, new TextDecoder().decode(bytes));
    } catch {
      this.index.delete(uri.toString());
    }
  }

  private update(document: vscode.TextDocument): Promise<void> {
    return this.indexText(document.uri, document.getText());
  }

  /** The names of a kind's resources on the platform, or undefined without a key or on a failure. */
  private namesOnPlatform(kind: string): Promise<Set<string> | undefined> {
    const cached = this.platformNames.get(kind);
    if (cached && Date.now() - cached.at < PLATFORM_TTL_MS) return cached.names;
    const names = (async () => {
      const key = await this.platform.apiKey();
      if (!key) return undefined;
      try {
        const listing = await this.platform.quietApi(key.key).get(kind);
        return new Set(resourceRows(kind, listing).rows.map((r) => r.name));
      } catch (error) {
        log.warn(
          `Reading the ${kind} names of ${this.platform.rootUrl} failed: ${String(error)}`,
        );
        return undefined;
      }
    })();
    this.platformNames.set(kind, { at: Date.now(), names });
    return names;
  }

  private checkOpen(): void {
    for (const document of vscode.workspace.textDocuments)
      if (ManifestDiagnostics.isManifest(document)) void this.check(document);
  }

  /** Warn about each name that no manifest defines and that the platform doesn't have. */
  async check(document: vscode.TextDocument): Promise<void> {
    if (
      !settings.checkReferences() ||
      !ManifestDiagnostics.isManifest(document)
    ) {
      this.diagnostics.delete(document.uri);
      return;
    }
    const version = document.version;
    const references =
      this.index.get(document.uri.toString())?.references ?? [];
    const found: vscode.Diagnostic[] = [];
    for (const reference of references) {
      if (this.index.definitions(reference.kinds, reference.name).length)
        continue;
      const lists = await Promise.all(
        reference.kinds.map((k) => this.namesOnPlatform(k)),
      );
      // without the platform's names, a name may be there: say nothing.
      if (lists.some((names) => names === undefined)) continue;
      if (lists.some((names) => names?.has(reference.name))) continue;
      const diagnostic = new vscode.Diagnostic(
        this.range(document, reference.span),
        `No ${kindsLabel(reference.kinds)} named '${reference.name}' in the workspace or on ${this.platform.host}.`,
        vscode.DiagnosticSeverity.Warning,
      );
      diagnostic.source = "smarter";
      diagnostic.code = REFERENCE_CODE;
      found.push(diagnostic);
    }
    if (document.version === version && !document.isClosed)
      this.diagnostics.set(document.uri, found);
  }

  private range(document: vscode.TextDocument, span: Span): vscode.Range {
    return new vscode.Range(
      document.positionAt(span.start),
      document.positionAt(span.end),
    );
  }

  private async location(uri: string, span: Span): Promise<vscode.Location> {
    const target = vscode.Uri.parse(uri);
    const document = await vscode.workspace.openTextDocument(target);
    return new vscode.Location(target, this.range(document, span));
  }

  /** The name at a position, as a definition or a reference, after indexing the document's text. */
  private async at(document: vscode.TextDocument, position: vscode.Position) {
    if (!ManifestDiagnostics.isManifest(document)) return undefined;
    await this.update(document);
    return this.index.at(document.uri.toString(), document.offsetAt(position));
  }

  /** The kinds that a name at a position is of: a definition's own, or a reference's possible ones. */
  private kindsOf(
    found:
      | { type: "definition"; item: Definition }
      | { type: "reference"; item: Reference },
  ): string[] {
    if (found.type === "definition") return [found.item.kind];
    const defined = this.index
      .definitions(found.item.kinds, found.item.name)
      .map((d) => d.item.kind);
    return defined.length ? [...new Set(defined)] : found.item.kinds;
  }

  async provideDefinition(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): Promise<vscode.Location[] | undefined> {
    const found = await this.at(document, position);
    if (found?.type !== "reference") return undefined;
    const { kinds, name } = found.item;
    const local = this.index.definitions(kinds, name);
    if (local.length)
      return Promise.all(local.map((d) => this.location(d.uri, d.item.span)));
    // not in the workspace: the platform's manifest, read-only, if there is a key.
    const key = await this.platform.apiKey();
    if (!key) return undefined;
    const api = this.platform.quietApi(key.key);
    for (const kind of kinds) {
      try {
        const manifest = await api.describe(kind, name);
        const uri = this.documents.set(
          [this.platform.host, kind, name],
          manifestYaml(manifest),
        );
        return [new vscode.Location(uri, new vscode.Position(0, 0))];
      } catch (error) {
        if (!(error instanceof SmarterApiError && error.status === 404)) {
          log.warn(`Reading ${kind} '${name}' failed: ${String(error)}`);
          return undefined;
        }
      }
    }
    return undefined;
  }

  async provideReferences(
    document: vscode.TextDocument,
    position: vscode.Position,
    context: vscode.ReferenceContext,
  ): Promise<vscode.Location[] | undefined> {
    const found = await this.at(document, position);
    if (!found) return undefined;
    const name = found.item.name;
    const kinds = this.kindsOf(found);
    const spans = [
      ...(context.includeDeclaration
        ? this.index.definitions(kinds, name)
        : []),
      ...kinds.flatMap((kind) => this.index.references(kind, name)),
    ];
    return Promise.all(spans.map((s) => this.location(s.uri, s.item.span)));
  }

  async prepareRename(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): Promise<{ range: vscode.Range; placeholder: string }> {
    const found = await this.at(document, position);
    if (!found)
      throw new Error(
        "Rename a manifest's metadata.name, or a name that refers to another resource.",
      );
    return {
      range: this.range(document, found.item.span),
      placeholder: found.item.name,
    };
  }

  async provideRenameEdits(
    document: vscode.TextDocument,
    position: vscode.Position,
    newName: string,
  ): Promise<vscode.WorkspaceEdit | undefined> {
    const found = await this.at(document, position);
    if (!found) return undefined;
    if (!/^\S+$/.test(newName))
      throw new Error("A resource's name can't be empty or contain spaces.");
    const name = found.item.name;
    const kinds = this.kindsOf(found);
    const spans = [
      ...this.index.definitions(kinds, name),
      ...kinds.flatMap((kind) => this.index.references(kind, name)),
    ];
    const edit = new vscode.WorkspaceEdit();
    for (const span of spans) {
      const location = await this.location(span.uri, span.item.span);
      edit.replace(location.uri, location.range, newName);
    }
    return edit;
  }

  dispose(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    for (const d of this.disposables) d.dispose();
  }
}
