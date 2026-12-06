/**
 * Commands that read from the platform rather than change it: a resource's logs, the platform's
 * status, a chat with an LLMClient, and the account's journal of api requests.
 */
import * as vscode from "vscode";
import { stringify } from "yaml";

import type { SmarterApi } from "./core/api";
import {
  ChatTurn,
  logText,
  replyText,
  sessionKeyOf,
  transcript,
} from "./core/chat";
import { resourceRows } from "./core/resources";
import { progress, resourceRefOf, targetFor } from "./commands";
import { log } from "./log";
import type { Platform } from "./platform";
import type { PlatformDocuments } from "./platformDocuments";

type Deps = { platform: Platform; documents: PlatformDocuments };

type Chat = { turns: ChatTurn[]; sessionKey?: string };

const CHAT_KIND = "LLMClient";

/** Open a read-only document of the extension's, beside the editor or in it. */
async function showDocument(uri: vscode.Uri, beside = false): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(document, {
    preview: false,
    viewColumn: beside ? vscode.ViewColumn.Beside : undefined,
    preserveFocus: beside,
  });
}

export function registerPlatformCommands(deps: Deps): vscode.Disposable[] {
  const { platform, documents } = deps;
  const chats = new Map<string, Chat>();

  /** The LLMClient to chat with: a view item's, the open manifest's, or one picked from the platform. */
  const llmclientFor = async (
    api: SmarterApi,
    arg: unknown,
  ): Promise<string | undefined> => {
    const ref = resourceRefOf(arg);
    if (ref?.kind === CHAT_KIND) return ref.name;
    const editor = vscode.window.activeTextEditor;
    if (
      !ref &&
      editor &&
      /^kind:\s*LLMClient\b/m.test(editor.document.getText())
    ) {
      const target = await targetFor(editor.document.uri);
      if (target?.kind === CHAT_KIND) return target.name;
    }
    const listing = await progress(
      `Reading the LLMClients of ${platform.host}...`,
      () => api.get(CHAT_KIND),
    );
    const names = resourceRows(CHAT_KIND, listing).rows.map((r) => r.name);
    if (!names.length) {
      void vscode.window.showInformationMessage(
        `${platform.host} has no LLMClients that you can chat with.`,
      );
      return undefined;
    }
    return vscode.window.showQuickPick(names, {
      placeHolder: `The LLMClient on ${platform.host} to chat with`,
    });
  };

  return [
    vscode.commands.registerCommand(
      "smarter.showLogs",
      async (arg?: unknown) => {
        const target =
          resourceRefOf(arg) ??
          (await targetFor(arg instanceof vscode.Uri ? arg : undefined));
        if (!target) return;
        const api = await platform.api();
        if (!api) return;
        try {
          const response = await progress(
            `Reading the logs of ${target.kind} '${target.name}'...`,
            () => api.logs(target.kind, target.name),
          );
          const text = logText(response);
          if (!text) {
            void vscode.window.showInformationMessage(
              `${platform.host} has no logs of ${target.kind} '${target.name}'.`,
            );
            return;
          }
          await showDocument(
            documents.set(
              [platform.host, target.kind, `${target.name}-logs`],
              text,
              ".log",
            ),
          );
        } catch (error) {
          await platform.reportError(
            `Reading the logs of ${target.kind} '${target.name}'`,
            error,
          );
        }
      },
    ),

    vscode.commands.registerCommand("smarter.showStatus", async () => {
      const api = await platform.api();
      if (!api) return;
      try {
        const [version, status] = await progress(
          `Reading the status of ${platform.host}...`,
          () => Promise.all([api.version(), api.status()]),
        );
        const text =
          `# The status of ${platform.rootUrl}, at ${new Date().toISOString()}\n` +
          stringify({ version, ...status }, { lineWidth: 0 });
        await showDocument(documents.set([platform.host, "status"], text));
      } catch (error) {
        await platform.reportError("Reading the platform's status", error);
      }
    }),

    vscode.commands.registerCommand("smarter.chat", async (arg?: unknown) => {
      const api = await platform.api();
      if (!api) return;
      let name: string | undefined;
      try {
        name = await llmclientFor(api, arg);
      } catch (error) {
        await platform.reportError("Reading the LLMClients", error);
        return;
      }
      if (!name) return;
      const host = platform.host;
      const key = `${host}/${name}`;
      let chat = chats.get(key);
      if (chat?.turns.length) {
        const choice = await vscode.window.showQuickPick(
          ["Continue the chat", "Start a new chat"],
          { placeHolder: `Chat with ${name}` },
        );
        if (!choice) return;
        if (choice === "Start a new chat") chat = undefined;
      }
      const current: Chat = chat ?? { turns: [] };
      chats.set(key, current);
      const show = () =>
        documents.set(
          ["chat", host, name],
          transcript(name, host, current.turns),
          ".md",
        );
      await showDocument(show(), true);
      for (;;) {
        const prompt = await vscode.window.showInputBox({
          title: `Chat with ${name} on ${host}`,
          prompt:
            "Your message. Press Escape to stop: Chat again continues the conversation.",
          ignoreFocusOut: true,
        });
        if (!prompt?.trim()) return;
        try {
          const result = await progress(`Asking ${name}...`, () =>
            api.prompt(name, prompt, {
              uid: vscode.env.machineId,
              newSession: !current.sessionKey,
              sessionKey: current.sessionKey,
            }),
          );
          current.sessionKey = sessionKeyOf(result) ?? current.sessionKey;
          current.turns.push({
            prompt,
            reply: replyText(result) ?? "_(no reply)_",
          });
          log.info(
            `chat with ${name} on ${api.rootUrl}: ${current.turns.length} turn(s)`,
          );
          show();
        } catch (error) {
          await platform.reportError(`Chat with ${name}`, error);
          return;
        }
      }
    }),

    vscode.commands.registerCommand("smarter.showJournal", async () => {
      const api = await platform.api();
      if (!api) return;
      try {
        const page = await progress(
          `Reading the journal of ${platform.host}...`,
          () => api.journal({ pageSize: 50 }),
        );
        const items = page.objects.map((entry) => ({
          label: `${entry.statusCode < 400 ? "$(pass)" : "$(error)"} ${entry.command} ${entry.thing}`,
          description: [
            entry.user ?? "anonymous",
            entry.createdAt ? new Date(entry.createdAt).toLocaleString() : "",
          ]
            .filter(Boolean)
            .join(" · "),
          detail: `HTTP ${entry.statusCode}`,
          key: entry.key,
        }));
        const choice = await vscode.window.showQuickPick(items, {
          placeHolder: `The newest ${items.length} of ${page.pagination.count} requests in the journal of ${platform.host}`,
          matchOnDescription: true,
        });
        if (!choice) return;
        const entry = await progress("Reading the journal entry...", () =>
          api.journalEntry(choice.key),
        );
        await showDocument(
          documents.set(
            [platform.host, "journal", choice.key.slice(0, 12)],
            JSON.stringify(entry, null, 2),
            ".json",
          ),
        );
      } catch (error) {
        await platform.reportError("Reading the journal", error);
      }
    }),
  ];
}
