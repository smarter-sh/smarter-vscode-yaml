/**
 * The Smarter Resources view: the platform's kinds, and the resources of each, read with the cli
 * api's `resources` and `get` when a kind is expanded. It never prompts: without an api key it is
 * empty, and its welcome content offers to set one.
 */
import * as vscode from "vscode";

import { KindRow, kindRows, ResourceRow, resourceRows } from "./core/resources";
import { log } from "./log";
import type { Platform } from "./platform";

export const VIEW_ID = "smarter.resources";

export type ResourceNode =
  | { type: "kind"; row: KindRow }
  | { type: "resource"; row: ResourceRow; deployable: boolean }
  | { type: "message"; text: string; error?: boolean };

export class ResourcesView
  implements vscode.TreeDataProvider<ResourceNode>, vscode.Disposable
{
  private readonly changeEmitter = new vscode.EventEmitter<
    ResourceNode | undefined
  >();
  readonly onDidChangeTreeData = this.changeEmitter.event;
  readonly view: vscode.TreeView<ResourceNode>;

  constructor(private readonly platform: Platform) {
    this.view = vscode.window.createTreeView(VIEW_ID, {
      treeDataProvider: this,
      showCollapseAll: true,
    });
    this.view.description = platform.host;
  }

  refresh(): void {
    this.view.description = this.platform.host;
    this.changeEmitter.fire(undefined);
  }

  getTreeItem(node: ResourceNode): vscode.TreeItem {
    if (node.type === "message") {
      const item = new vscode.TreeItem(node.text);
      item.iconPath = new vscode.ThemeIcon(node.error ? "error" : "info");
      item.tooltip = node.text;
      return item;
    }
    if (node.type === "kind") {
      const item = new vscode.TreeItem(
        node.row.kind,
        vscode.TreeItemCollapsibleState.Collapsed,
      );
      item.id = `kind/${node.row.kind}`;
      item.iconPath = new vscode.ThemeIcon("symbol-class");
      item.tooltip = node.row.plural;
      item.contextValue = "smarterKind";
      return item;
    }
    const { row } = node;
    const item = new vscode.TreeItem(row.name);
    item.id = `resource/${row.kind}/${row.name}`;
    item.description =
      row.deployed === true
        ? "deployed"
        : row.deployed === false && node.deployable
          ? "not deployed"
          : row.description;
    const tooltip = new vscode.MarkdownString();
    tooltip.appendMarkdown(`**${row.kind}** \`${row.name}\``);
    if (row.description) tooltip.appendMarkdown(`\n\n${row.description}`);
    if (row.deployed !== undefined)
      tooltip.appendMarkdown(
        `\n\n${row.deployed ? "Deployed" : "Not deployed"}`,
      );
    if (row.updatedAt)
      tooltip.appendMarkdown(
        `\n\nUpdated ${new Date(row.updatedAt).toLocaleString()}`,
      );
    item.tooltip = tooltip;
    item.iconPath = new vscode.ThemeIcon(
      row.deployed ? "cloud" : "symbol-file",
    );
    // e.g. "smarterResource kind:LLMClient deployable", for the context menu's when clauses.
    item.contextValue = `smarterResource kind:${row.kind}${node.deployable ? " deployable" : ""}`;
    item.command = {
      command: "smarter.resources.open",
      title: "Open Manifest",
      arguments: [{ kind: row.kind, name: row.name }],
    };
    return item;
  }

  async getChildren(node?: ResourceNode): Promise<ResourceNode[]> {
    if (node && node.type !== "kind") return [];
    const key = await this.platform.apiKey();
    if (!key) return []; // the view's welcome content offers to set one.
    const api = this.platform.quietApi(key.key);
    try {
      if (!node)
        return kindRows(await api.resources()).map((row) => ({
          type: "kind",
          row,
        }));
      const { rows, unnamed } = resourceRows(
        node.row.kind,
        await api.get(node.row.kind),
      );
      const nodes: ResourceNode[] = rows.map((row) => ({
        type: "resource",
        row,
        deployable: node.row.deployable,
      }));
      if (unnamed)
        nodes.push({
          type: "message",
          text: `${unnamed} without a name, not shown`,
        });
      if (!nodes.length)
        nodes.push({ type: "message", text: `No ${node.row.plural}` });
      return nodes;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn(
        `Reading ${node ? `the ${node.row.kind} resources` : "the kinds"} of ${this.platform.rootUrl} failed: ${message}`,
      );
      return [{ type: "message", text: message, error: true }];
    }
  }

  dispose(): void {
    this.view.dispose();
    this.changeEmitter.dispose();
  }
}
