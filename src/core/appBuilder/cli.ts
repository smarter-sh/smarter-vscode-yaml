/**
 * Running `smarter app connect --json_lines`, the smarter cli's command that connects a folder to a
 * project: its parameters, and what it prints. See the cli's ADR-023.
 */
import { isRecord } from "../yamlDoc";
import type { FolderConnectionState } from "./protocol";

/** The code with which the cli fails when the person must agree to connect a folder that has files. */
export const FOLDER_HAS_FILES = "folder_has_files";

export type CliEvent = { event: string; message: string; code?: string };

/** The command's parameters. The api key is never one of them: other programs can read a command line. */
export function connectArguments(
  folder: string,
  projectId: string,
  isAgreed: boolean,
): string[] {
  const parameters = [
    "app",
    "connect",
    folder,
    "--project",
    projectId,
    "--json_lines",
    // the platform answers late on purpose, so a shorter timeout in the cli's configuration would fail.
    "--timeout",
    "2m",
  ];
  if (isAgreed) parameters.push("--yes");
  return parameters;
}

/** The command's environment: the extension's own, with the platform and the key. */
export function connectEnvironment(
  environment: Record<string, string | undefined>,
  rootUrl: string,
  apiKey: string,
): Record<string, string | undefined> {
  const result = { ...environment };
  // VS Code sets it for itself, and it would turn an Electron app that the person runs into plain Node.js.
  delete result.ELECTRON_RUN_AS_NODE;
  result.SMARTER_BASE_URL = rootUrl;
  result.SMARTER_API_KEY = apiKey;
  return result;
}

/** One line of the command's output, or undefined if it isn't an event. */
export function parseCliEvent(line: string): CliEvent | undefined {
  try {
    const json: unknown = JSON.parse(line);
    if (!isRecord(json) || typeof json.event !== "string") return undefined;
    return {
      event: json.event,
      message: typeof json.message === "string" ? json.message : "",
      code: typeof json.code === "string" ? json.code : undefined,
    };
  } catch {
    return undefined;
  }
}

/** The connection's state after an event. An event that isn't about the state, or that is newer, keeps it. */
export function stateAfter(
  state: FolderConnectionState,
  { event, message }: CliEvent,
): FolderConnectionState {
  const { path } = state;
  switch (event) {
    case "connecting":
      return { state: "connecting", path };
    case "connected":
      return { state: "connected", path };
    case "unreachable":
      return { state: "unreachable", path, message };
    case "notice":
      return { ...state, message };
    case "disconnected":
      return { state: "none" };
    case "failed":
      return { state: "failed", path, message };
    default:
      return state;
  }
}

/** Why the command ended without saying so, from what it printed to stderr, or from the error of starting it. */
export function explainExit(
  path: string,
  stderr: string,
  startError?: { code?: string; message: string },
): FolderConnectionState {
  if (startError?.code === "ENOENT")
    return {
      state: "failed",
      path,
      needsCli: true,
      message:
        "The smarter cli isn't installed. It connects the folder, and runs App Builder's commands there by your rules.",
    };
  if (/unknown (flag|command)/.test(stderr))
    return {
      state: "failed",
      path,
      needsCli: true,
      message: "This version of the smarter cli can't do this. Update it.",
    };
  const lines = stderr.trim().split("\n");
  const last = lines[lines.length - 1]?.replace(/^Error: /, "");
  return {
    state: "failed",
    path,
    message: startError?.message ?? (last || "The smarter cli stopped."),
  };
}

/** The id of the project that a folder belongs to, from the marker that the cli keeps in it. */
export function projectOfMarker(text: string): string | undefined {
  try {
    const json: unknown = JSON.parse(text);
    const id = isRecord(json) ? json.projectId : undefined;
    return typeof id === "string" && /^[\w-]+$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}
