/**
 * Language model tools, for AI assistants in VS Code (e.g. Copilot's agent mode) that write and fix
 * Smarter manifests: validate a manifest, look up a kind, and read the platform's resources. They
 * only read. Apply, deploy and delete stay with the user, behind their confirmations (ADR-008).
 */
import * as path from "path";
import * as vscode from "vscode";

import { cleanDescription } from "./core/schema";
import { docsUrl } from "./core/docs";
import { resourceRows } from "./core/resources";
import type { SchemaStore } from "./core/schemaStore";
import {
  kindReport,
  kindsReport,
  platformReport,
  problemsReport,
  resourcesReport,
} from "./core/tools";
import { validateText } from "./core/validate";
import { isRecord, parseManifests } from "./core/yamlDoc";
import { log } from "./log";
import type { Platform } from "./platform";
import { manifestYaml } from "./providers";
import { settings } from "./settings";

type ValidateInput = { file?: string; manifest?: string; onPlatform?: boolean };
type KindInput = { kind?: string; includeSchema?: boolean };
type ResourcesInput = { kind: string };
type DescribeInput = { kind: string; name: string };

const result = (text: string) =>
  new vscode.LanguageModelToolResult([new vscode.LanguageModelTextPart(text)]);

export function registerTools(deps: {
  platform: Platform;
  schemas: SchemaStore;
}): vscode.Disposable[] {
  const { platform, schemas } = deps;

  /** The platform's client, or an error that tells the assistant what the user must do. */
  const api = async () => {
    const key = await platform.apiKey();
    if (!key)
      throw new Error(
        `There is no API key for ${platform.host}. Ask the user to run "Smarter: Set API Key".`,
      );
    return platform.quietApi(key.key);
  };

  /** A kind's name as the schemas spell it, or an error that lists the kinds. */
  const canonicalKind = async (kind: string) => {
    const kinds = await schemas.kinds();
    const found = kinds.find((k) => k.toLowerCase() === kind.toLowerCase());
    if (!found)
      throw new Error(
        `There is no kind '${kind}'. The kinds are: ${kinds.join(", ")}.`,
      );
    return found;
  };

  /** The manifest text to validate: given, from a file, or the active editor's. */
  const manifestText = async (input: ValidateInput) => {
    if (input.manifest?.trim()) return input.manifest;
    if (input.file) {
      const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
      const uri =
        /^[a-z][\w+.-]*:/i.test(input.file) && !path.isAbsolute(input.file)
          ? vscode.Uri.parse(input.file)
          : path.isAbsolute(input.file) || !folder
            ? vscode.Uri.file(input.file)
            : vscode.Uri.joinPath(folder, input.file);
      return (await vscode.workspace.openTextDocument(uri)).getText();
    }
    const editor = vscode.window.activeTextEditor;
    if (editor) return editor.document.getText();
    throw new Error("Give a manifest's YAML text or its file.");
  };

  const platformReads = (what: string) => ({
    title: `Read from ${platform.host}`,
    message: new vscode.MarkdownString(
      `Read ${what} from **${platform.host}** with your API key, for the assistant.`,
    ),
  });

  return [
    vscode.lm.registerTool<ValidateInput>("smarter_validateManifest", {
      prepareInvocation: (options) => ({
        invocationMessage: options.input.onPlatform
          ? `Validating the manifest on ${platform.host}`
          : "Validating the manifest",
        confirmationMessages: options.input.onPlatform
          ? platformReads("the validation of the manifest")
          : undefined,
      }),
      invoke: async (options) => {
        const text = await manifestText(options.input);
        const problems = await validateText(text, {
          schemaFor: (kind) => schemas.schema(kind),
          kinds: await schemas.kinds(),
          unknownKeys: settings.unknownKeys(),
        });
        const parts = [problemsReport(text, problems)];
        if (options.input.onPlatform) {
          const client = await api();
          for (const manifest of parseManifests(text)) {
            if (!manifest.isManifest) continue;
            const slice = text.slice(manifest.span.start, manifest.span.end);
            parts.push(
              platformReport(platform.host, await client.validate(slice)),
            );
          }
        }
        return result(parts.join("\n\n"));
      },
    }),

    vscode.lm.registerTool<KindInput>("smarter_getKind", {
      prepareInvocation: (options) => ({
        invocationMessage: options.input.kind
          ? `Reading the ${options.input.kind} kind`
          : "Listing the Smarter kinds",
      }),
      invoke: async (options) => {
        const describe = async (kind: string) => {
          const example = await schemas.example(kind);
          const metadata =
            isRecord(example) && isRecord(example.metadata)
              ? example.metadata
              : undefined;
          return {
            example,
            description: cleanDescription(
              typeof metadata?.description === "string"
                ? metadata.description
                : (await schemas.schema(kind))?.description,
            ),
          };
        };
        if (!options.input.kind) {
          const kinds = await Promise.all(
            (await schemas.kinds()).map(async (kind) => ({
              kind,
              description: (await describe(kind)).description || undefined,
            })),
          );
          return result(kindsReport(kinds));
        }
        const kind = await canonicalKind(options.input.kind);
        const { example, description } = await describe(kind);
        const schema = await schemas.schema(kind);
        return result(
          kindReport({
            kind,
            description,
            docsUrl: docsUrl(kind, schema),
            exampleYaml: example ? manifestYaml(example) : undefined,
            schema: options.input.includeSchema ? schema : undefined,
          }),
        );
      },
    }),

    vscode.lm.registerTool<ResourcesInput>("smarter_listResources", {
      prepareInvocation: (options) => ({
        invocationMessage: `Listing the ${options.input.kind} resources of ${platform.host}`,
        confirmationMessages: platformReads(
          `the names of your ${options.input.kind} resources`,
        ),
      }),
      invoke: async (options) => {
        const kind = await canonicalKind(options.input.kind);
        const { rows, unnamed } = resourceRows(
          kind,
          await (await api()).get(kind),
        );
        log.info(`tool: listed ${rows.length} ${kind} resource(s)`);
        return result(resourcesReport(kind, platform.host, rows, unnamed));
      },
    }),

    vscode.lm.registerTool<DescribeInput>("smarter_describeResource", {
      prepareInvocation: (options) => ({
        invocationMessage: `Reading ${options.input.kind} '${options.input.name}' from ${platform.host}`,
        confirmationMessages: platformReads(
          `the manifest of ${options.input.kind} '${options.input.name}'`,
        ),
      }),
      invoke: async (options) => {
        const kind = await canonicalKind(options.input.kind);
        const manifest = await (await api()).describe(kind, options.input.name);
        return result(
          `The manifest of ${kind} '${options.input.name}' on ${platform.host}. Secret values are masked.\n\n` +
            "```yaml\n" +
            manifestYaml(manifest) +
            "```",
        );
      },
    }),
  ];
}
