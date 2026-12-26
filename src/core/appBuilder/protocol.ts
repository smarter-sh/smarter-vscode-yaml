/**
 * The messages between the extension and App Builder's webview (src/webview). The webview displays what
 * the extension tells it, and asks for everything else: it has no api key, and no access to the network.
 */
import type { AppEvent, AppProject, AppProjectDetail } from "../api";

/** The folder on this computer that the extension connects with the smarter cli. */
export type FolderConnectionState = {
  state: "none" | "connecting" | "connected" | "unreachable" | "failed";
  path?: string;
  /** What the person should know, e.g. why it failed. */
  message?: string;
  /** Whether the smarter cli has to be installed, or updated. */
  needsCli?: boolean;
};

export type AppBuilderState =
  | { screen: "loading" }
  | { screen: "signIn"; host: string }
  | { screen: "unsupported"; host: string }
  | { screen: "error"; host: string; message: string }
  | { screen: "projects"; host: string; projects: AppProject[] }
  | {
      screen: "project";
      host: string;
      detail: AppProjectDetail;
      /** The url of the project's chat api, which the webview passes to Smarter Chat. */
      chatUrl: string;
      folder: FolderConnectionState;
      /** Whether the person trusts the workspace. No folder is connected in one that they don't. */
      isTrusted: boolean;
      /** What one of App Builder's team did last. */
      activity: Pick<AppEvent, "member" | "activity"> | null;
    };

/** What the person does in the webview. */
export type Action =
  | { name: "setApiKey" }
  | { name: "selectPlatform" }
  | { name: "refresh" }
  | { name: "showProjects" }
  | { name: "createProject" }
  | { name: "openProject"; id: string }
  | { name: "openInConsole" }
  | { name: "openFile"; path: string }
  | { name: "saveSecret"; secret: string }
  | { name: "apply" }
  | { name: "cancelTeam" }
  | { name: "connectFolder" }
  | { name: "disconnectFolder" }
  | { name: "installCli" }
  | { name: "trustWorkspace" }
  | { name: "openLink"; url: string };

/** One of Smarter Chat's requests, which the extension sends. */
export type ChatRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: Uint8Array;
};

export type WebviewMessage =
  | { type: "ready" }
  | { type: "action"; action: Action }
  | { type: "request"; id: number; request: ChatRequest }
  | { type: "abort"; id: number };

export type HostMessage =
  | { type: "state"; state: AppBuilderState }
  | {
      type: "response";
      id: number;
      status: number;
      statusText: string;
      headers: Record<string, string>;
    }
  | { type: "chunk"; id: number; data: Uint8Array }
  | { type: "end"; id: number; error?: string };
