/**
 * App Builder in the right sidebar: the person's projects, and the conversation in which they design an
 * app. The webview (src/webview) only displays. The extension holds the api key, sends every request, and
 * decides what an action does. See ADR-027.
 */
import { randomBytes } from "crypto";
import * as path from "path";
import * as vscode from "vscode";

import { SmarterApi, SmarterApiError } from "../core/api";
import { projectOfMarker } from "../core/appBuilder/cli";
import type {
  Action,
  AppBuilderState,
  HostMessage,
  WebviewMessage,
} from "../core/appBuilder/protocol";
import { log } from "../log";
import type { Platform } from "../platform";
import type { PlatformDocuments } from "../platformDocuments";
import { ChatRequests } from "./chatRequests";
import { FolderConnection } from "./folder";
import { LiveProject } from "./liveProject";

export const VIEW_ID = "smarter.appBuilder";

/** The project that this window had open last. */
const OPEN_PROJECT_KEY = "smarter.appBuilder.project";

/** The folder that another window opens, to connect it there. */
const PENDING_FOLDER_KEY = "smarter.appBuilder.pendingFolder";
const PENDING_FOLDER_MILLISECONDS = 5 * 60 * 1000;

/** The file in which the smarter cli remembers which project a folder belongs to. */
const MARKER_PATH = [".smarter", "app.json"];

const CLI_URL =
  "https://docs.smarter.sh/en/latest/smarter-framework/smarter-cli.html";

const MAXIMUM_NAME_LENGTH = 100;

type OpenProject = { rootUrl: string; id: string };
type PendingFolder = OpenProject & { path: string; at: number };

export class AppBuilderView
  implements vscode.WebviewViewProvider, vscode.Disposable
{
  private view?: vscode.WebviewView;
  private state: AppBuilderState = { screen: "loading" };
  private readonly folder = new FolderConnection();
  private readonly requests = new ChatRequests((message) => this.post(message));
  private project?: LiveProject;
  private hasStarted = false;
  /** Counts what the person opens, so that the answer to an earlier request can't replace a later one's. */
  private opening = 0;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly platform: Platform,
    private readonly documents: PlatformDocuments,
  ) {
    this.disposables.push(
      this.folder,
      this.folder.onDidChange(() => this.render()),
      platform.onDidChange(() => {
        this.closeProject();
        if (this.hasStarted) void this.start();
      }),
      vscode.workspace.onDidGrantWorkspaceTrust(() => this.render()),
      vscode.window.registerWebviewViewProvider(VIEW_ID, this, {
        // a conversation goes on while the person looks at another view.
        webviewOptions: { retainContextWhenHidden: true },
      }),
    );
    const commands: Record<string, () => unknown> = {
      "smarter.openAppBuilder": () =>
        vscode.commands.executeCommand(`${VIEW_ID}.focus`),
      "smarter.appBuilder.newApp": () => this.createProject(),
      "smarter.appBuilder.showApps": () => this.showProjects(),
      "smarter.appBuilder.renameApp": () => this.renameProject(),
      "smarter.appBuilder.openInConsole": () => this.openInConsole(),
      "smarter.appBuilder.refresh": () => this.refresh(),
    };
    for (const [name, run] of Object.entries(commands))
      this.disposables.push(vscode.commands.registerCommand(name, run));
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const root = vscode.Uri.joinPath(
      this.context.extensionUri,
      "dist",
      "webview",
    );
    view.webview.options = { enableScripts: true, localResourceRoots: [root] };
    view.webview.onDidReceiveMessage((message: WebviewMessage) =>
      this.receive(message),
    );
    view.onDidChangeVisibility(() => this.project?.setVisible(view.visible));
    view.onDidDispose(() => {
      this.view = undefined;
      this.requests.abortAll();
      this.project?.setVisible(false);
    });
    view.webview.html = this.html(view.webview, root);
  }

  /** The page, which can load the extension's own files, and nothing from the network. */
  private html(webview: vscode.Webview, root: vscode.Uri): string {
    const nonce = randomBytes(16).toString("base64");
    const script = webview.asWebviewUri(vscode.Uri.joinPath(root, "index.js"));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(root, "index.css"));
    const policy = [
      "default-src 'none'",
      // the first script by its nonce, and the chunks that it loads by their source.
      `script-src 'nonce-${nonce}' ${webview.cspSource}`,
      // the chat, KaTeX and Mermaid set styles on what they draw.
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource} data:`,
      `img-src ${webview.cspSource} data: blob:`,
      "media-src data: blob:",
    ].join("; ");
    const language = vscode.env.language.replace(/[^\w-]/g, "");
    return `<!DOCTYPE html>
<html lang="${language}">
  <head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="${policy}">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="stylesheet" href="${style}">
    <title>App Builder</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" nonce="${nonce}" src="${script}"></script>
  </body>
</html>`;
  }

  private post(message: HostMessage): void {
    void this.view?.webview.postMessage(message);
  }

  private show(state: AppBuilderState): void {
    this.state = state;
    const isOpen = state.screen === "project";
    void vscode.commands.executeCommand(
      "setContext",
      "smarter.appBuilder.isProjectOpen",
      isOpen,
    );
    if (this.view)
      this.view.description = isOpen ? undefined : this.platform.host;
    this.post({ type: "state", state });
  }

  /** Show the open project as it is now. */
  private render(): void {
    const project = this.project;
    if (!project?.detail) return;
    this.show({
      screen: "project",
      host: this.platform.host,
      detail: project.detail,
      chatUrl: project.api.rootUrl + project.detail.chat.apiPath,
      folder: this.folder.state,
      isTrusted: vscode.workspace.isTrusted,
      activity: project.activity,
    });
  }

  private receive(message: WebviewMessage): void {
    switch (message.type) {
      case "ready":
        if (this.hasStarted) this.post({ type: "state", state: this.state });
        else void this.start();
        return;
      case "action":
        void this.act(message.action);
        return;
      case "abort":
        this.requests.abort(message.id);
        return;
      case "request": {
        const { id, request } = message;
        const { api, detail } = this.project ?? {};
        if (api && detail)
          void this.requests.send(id, request, api, detail.chat);
        else this.post({ type: "end", id, error: "No project is open." });
      }
    }
  }

  private async act(action: Action): Promise<void> {
    switch (action.name) {
      case "setApiKey":
        await vscode.commands.executeCommand("smarter.setApiKey");
        return;
      case "selectPlatform":
        await vscode.commands.executeCommand("smarter.selectPlatform");
        return;
      case "refresh":
        return this.refresh();
      case "showProjects":
        return this.showProjects();
      case "createProject":
        return this.createProject();
      case "openProject":
        return this.openProject(action.id);
      case "openInConsole":
        return this.openInConsole();
      case "openFile":
        return this.openFile(action.path);
      case "saveSecret":
        return this.saveSecret(action.secret);
      case "apply":
        return this.apply();
      case "cancelTeam":
        return this.cancelTeam();
      case "connectFolder":
        return this.connectFolder();
      case "disconnectFolder":
        this.folder.disconnect();
        return;
      case "installCli":
        await vscode.env.openExternal(vscode.Uri.parse(CLI_URL));
        return;
      case "trustWorkspace":
        await vscode.commands.executeCommand("workbench.trust.manage");
        return;
      case "openLink":
        return this.openLink(action.url);
    }
  }

  /** The platform's client, without asking for a key: the sidebar has a button for that. */
  private async api(): Promise<SmarterApi | undefined> {
    const key = await this.platform.apiKey();
    if (key) return this.platform.quietApi(key.key);
    this.show({ screen: "signIn", host: this.platform.host });
    return undefined;
  }

  private fail(error: unknown): void {
    const host = this.platform.host;
    const message = error instanceof Error ? error.message : String(error);
    log.warn(`App Builder on ${host}: ${message}`);
    if (error instanceof SmarterApiError && error.status === 401)
      this.show({ screen: "signIn", host });
    else this.show({ screen: "error", host, message });
  }

  /** Open the project that this window had open, or that a folder of the workspace belongs to, or the list. */
  private async start(): Promise<void> {
    this.hasStarted = true;
    const pending = await this.takePendingFolder();
    if (pending) {
      await this.openProject(pending.id);
      if (this.project?.detail) await this.connect(pending.path);
      return;
    }
    const last = this.context.workspaceState.get<OpenProject>(OPEN_PROJECT_KEY);
    const marked = await this.markedFolder();
    const id =
      last?.rootUrl === this.platform.rootUrl ? last.id : marked?.projectId;
    if (id) await this.openProject(id, true);
    else await this.showProjects();
  }

  private async refresh(): Promise<void> {
    if (this.project?.detail) await this.project.refresh();
    else await this.start();
  }

  private closeProject(): void {
    this.opening++;
    this.requests.abortAll();
    this.folder.disconnect();
    this.project?.dispose();
    this.project = undefined;
  }

  private async showProjects(): Promise<void> {
    this.closeProject();
    const opening = this.opening;
    await this.context.workspaceState.update(OPEN_PROJECT_KEY, undefined);
    this.show({ screen: "loading" });
    const api = await this.api();
    if (!api) return;
    const host = this.platform.host;
    try {
      const projects = await api.appProjects();
      if (opening === this.opening)
        this.show({ screen: "projects", host, projects });
    } catch (error) {
      if (opening !== this.opening) return;
      // a platform from before the api, or whose administrator turned App Builder off.
      if (error instanceof SmarterApiError && error.status === 404)
        this.show({ screen: "unsupported", host });
      else this.fail(error);
    }
  }

  /** Open a project. One that is gone, or somebody else's, opens the list if the person didn't ask for it. */
  private async openProject(id: string, isRemembered = false): Promise<void> {
    if (!/^[\w-]+$/.test(id)) return;
    this.closeProject();
    const opening = this.opening;
    this.show({ screen: "loading" });
    const api = await this.api();
    if (!api) return;
    const project = new LiveProject(id, api);
    try {
      await project.load();
    } catch (error) {
      project.dispose();
      if (opening !== this.opening) return;
      if (isRemembered) await this.showProjects();
      else this.fail(error);
      return;
    }
    if (opening !== this.opening) {
      project.dispose();
      return;
    }
    this.project = project;
    project.onDidChange(() => this.render());
    project.setVisible(this.view?.visible ?? false);
    const open: OpenProject = { rootUrl: this.platform.rootUrl, id };
    await this.context.workspaceState.update(OPEN_PROJECT_KEY, open);
    this.render();
  }

  private askName(title: string, value = ""): Thenable<string | undefined> {
    return vscode.window.showInputBox({
      title,
      value,
      prompt: "The app's name, e.g. Clinic front desk.",
      validateInput: (text) => {
        const length = text.trim().length;
        if (length === 0) return "Enter a name.";
        return length > MAXIMUM_NAME_LENGTH
          ? `Use at most ${MAXIMUM_NAME_LENGTH} characters.`
          : undefined;
      },
    });
  }

  private async createProject(): Promise<void> {
    await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
    const api = await this.platform.api();
    if (!api) return;
    const name = await this.askName(`New app on ${this.platform.host}`);
    if (!name) return;
    try {
      this.hasStarted = true;
      const project = await api.createAppProject(name.trim());
      await this.openProject(project.id);
    } catch (error) {
      await this.platform.reportError("Creating the app", error);
    }
  }

  private async renameProject(): Promise<void> {
    const project = this.project;
    if (!project?.detail) return;
    const name = await this.askName(
      "Rename the app",
      project.detail.project.name,
    );
    if (!name) return;
    try {
      await project.api.renameAppProject(project.id, name.trim());
      await project.refresh();
    } catch (error) {
      await this.platform.reportError("Renaming the app", error);
    }
  }

  private async openInConsole(): Promise<void> {
    const detail = this.project?.detail;
    const page = detail ? detail.project.consolePath : "/app-builder/";
    await vscode.env.openExternal(
      vscode.Uri.parse(this.platform.rootUrl + page),
    );
  }

  /** Open a link of the conversation: a project here, one of the app's files in the editor, or the browser. */
  private async openLink(href: string): Promise<void> {
    const files = this.project?.detail?.files ?? [];
    const file = files.find(({ path: name }) => name === href);
    if (file) return this.openFile(file.path);
    const root = this.platform.rootUrl;
    if (!URL.canParse(href, root)) return;
    const url = new URL(href, root);
    const id = /^\/app-builder\/([\w-]+)\/?$/.exec(url.pathname)?.[1];
    if (id && url.origin === new URL(root).origin) return this.openProject(id);
    if (["http:", "https:", "mailto:"].includes(url.protocol))
      await vscode.env.openExternal(vscode.Uri.parse(url.toString()));
  }

  /** Open one of the app's files: the folder's own, or else a read-only copy of the platform's. */
  private async openFile(name: string): Promise<void> {
    const project = this.project;
    const isFile = project?.detail?.files.some((file) => file.path === name);
    if (!project || !isFile) return;
    const root = await this.localFolder();
    if (root) {
      const uri = vscode.Uri.file(path.join(root, name));
      const isInside = !path.relative(root, uri.fsPath).startsWith("..");
      try {
        if (isInside) {
          await vscode.workspace.fs.stat(uri);
          await vscode.commands.executeCommand("vscode.open", uri);
          return;
        }
      } catch {
        // the folder doesn't have it yet.
      }
    }
    try {
      const text = await project.api.appFile(project.id, name);
      const uri = this.documents.set(
        [this.platform.host, "app-builder", project.id, ...name.split("/")],
        text,
        "",
      );
      await vscode.commands.executeCommand("vscode.open", uri);
    } catch (error) {
      await this.platform.reportError(`Opening ${name}`, error);
    }
  }

  private async saveSecret(name: string): Promise<void> {
    const project = this.project;
    const secret = project?.detail?.secrets.find((item) => item.name === name);
    if (!project || !secret) return;
    // VS Code's own input box, so that the value never reaches the webview.
    const value = await vscode.window.showInputBox({
      title: `The Secret ${secret.name}`,
      prompt: `${secret.description} It is saved encrypted on ${this.platform.host}, and App Builder never sees it.`,
      password: true,
      ignoreFocusOut: true,
    });
    if (!value?.trim()) return;
    try {
      await project.api.saveAppSecret(project.id, secret.name, value);
      await project.refresh();
    } catch (error) {
      await this.platform.reportError(`Saving the Secret ${name}`, error);
    }
  }

  private async apply(): Promise<void> {
    const project = this.project;
    const manifests = project?.detail?.manifests.filter(
      ({ state }) => state === "new" || state === "modified",
    );
    if (!project || !manifests?.length) return;
    const choice = await vscode.window.showWarningMessage(
      `Apply ${manifests.length === 1 ? "this manifest" : `these ${manifests.length} manifests`} to ${this.platform.host}?`,
      {
        modal: true,
        detail: manifests
          .map(({ kind, name, state }) =>
            state === "new" ? `${kind} ${name}` : `${kind} ${name} (changed)`,
          )
          .join("\n"),
      },
      "Apply",
    );
    if (choice !== "Apply") return;
    try {
      const { results } = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Applying to ${this.platform.host}...`,
        },
        () =>
          project.api.applyApp(
            project.id,
            manifests.map((manifest) => manifest.path),
          ),
      );
      const applied = results.filter(({ status }) => status === "applied");
      const summary = `Applied ${applied.length} of ${results.length} manifests to ${this.platform.host}.`;
      if (applied.length === results.length)
        void vscode.window.showInformationMessage(summary);
      else
        void vscode.window.showErrorMessage(
          `${summary} The sidebar's list of manifests says what went wrong.`,
        );
    } catch (error) {
      await this.platform.reportError("Applying the app", error);
    }
    await project.refresh();
  }

  private async cancelTeam(): Promise<void> {
    const project = this.project;
    if (!project) return;
    try {
      await project.api.cancelAppTeam(project.id);
    } catch (error) {
      // 409: the team finished a moment earlier.
      if (!(error instanceof SmarterApiError && error.status === 409))
        await this.platform.reportError("Stopping the team", error);
    }
    await project.refresh();
  }

  /** The workspace's folder that the smarter cli connected to a project before: to the given one, or to any. */
  private async markedFolder(
    projectId?: string,
  ): Promise<{ path: string; projectId: string } | undefined> {
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      if (folder.uri.scheme !== "file") continue;
      try {
        const bytes = await vscode.workspace.fs.readFile(
          vscode.Uri.joinPath(folder.uri, ...MARKER_PATH),
        );
        const id = projectOfMarker(new TextDecoder().decode(bytes));
        if (id && (!projectId || id === projectId))
          return { path: folder.uri.fsPath, projectId: id };
      } catch {
        // the folder was never connected.
      }
    }
    return undefined;
  }

  /** The folder on this computer that has the open project's files. */
  private async localFolder(): Promise<string | undefined> {
    const { state, path: connected } = this.folder.state;
    if (connected && (state === "connected" || state === "unreachable"))
      return connected;
    return (await this.markedFolder(this.project?.id))?.path;
  }

  private async connect(folder: string): Promise<void> {
    const project = this.project;
    const key = await this.platform.apiKey();
    if (!project || !key || project !== this.project) return;
    this.folder.connect({
      path: folder,
      projectId: project.id,
      rootUrl: project.api.rootUrl,
      apiKey: key.key,
    });
  }

  private async connectFolder(): Promise<void> {
    const project = this.project;
    if (!project || !vscode.workspace.isTrusted) return;
    const known = await this.markedFolder(project.id);
    if (known) return this.connect(known.path);

    const other = "Choose another folder...";
    const folders = (vscode.workspace.workspaceFolders ?? []).filter(
      ({ uri }) => uri.scheme === "file",
    );
    let folder: string | undefined;
    if (folders.length) {
      const items = folders.map(({ name, uri }) => ({
        label: name,
        description: uri.fsPath,
      }));
      const choice = await vscode.window.showQuickPick(
        [...items, { label: other, description: "" }],
        {
          title: "Connect a folder",
          placeHolder:
            "App Builder works in this folder, by the rules in its .claude/settings.local.json",
        },
      );
      if (!choice) return;
      folder = choice.description || undefined;
    }
    if (folder) return this.connect(folder);

    const chosen = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      title: "Choose a folder for the app, or make a new one",
      openLabel: "Choose",
    });
    if (!chosen?.length || project !== this.project) return;
    const open = await vscode.window.showInformationMessage(
      `Open ${chosen[0].fsPath} in this window?`,
      {
        modal: true,
        detail: "You then see the app's files beside the conversation.",
      },
      "Open and Connect",
      "Only Connect",
    );
    if (open === "Only Connect") return this.connect(chosen[0].fsPath);
    if (open !== "Open and Connect") return;
    // the window starts again with the folder, and connects it then.
    const pending: PendingFolder = {
      rootUrl: this.platform.rootUrl,
      id: project.id,
      path: chosen[0].fsPath,
      at: Date.now(),
    };
    await this.context.globalState.update(PENDING_FOLDER_KEY, pending);
    await vscode.commands.executeCommand("vscode.openFolder", chosen[0]);
  }

  /** The folder that the person has just opened in order to connect it, if this window is the one. */
  private async takePendingFolder(): Promise<PendingFolder | undefined> {
    const pending =
      this.context.globalState.get<PendingFolder>(PENDING_FOLDER_KEY);
    if (!pending) return undefined;
    const isHere = vscode.workspace.workspaceFolders?.some(
      ({ uri }) => uri.fsPath === pending.path,
    );
    const isRecent = Date.now() - pending.at < PENDING_FOLDER_MILLISECONDS;
    if (isRecent && !isHere) return undefined;
    await this.context.globalState.update(PENDING_FOLDER_KEY, undefined);
    const isSamePlatform = pending.rootUrl === this.platform.rootUrl;
    return isRecent && isSamePlatform ? pending : undefined;
  }

  dispose(): void {
    this.closeProject();
    vscode.Disposable.from(...this.disposables).dispose();
  }
}
