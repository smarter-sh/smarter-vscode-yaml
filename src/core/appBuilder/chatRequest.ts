/**
 * What the webview may send with the person's api key: the requests of Smarter Chat, for the chat of the
 * open project. The webview shows text that an LLM wrote, so the extension checks each request as if that
 * text had managed to run as a script.
 */
import { isRecord } from "../yamlDoc";
import type { ChatRequest } from "./protocol";

/** The chat api's routes that Smarter Chat uses. */
const ROUTES = [
  "",
  "config/",
  "prompt/",
  "feedback/",
  "transcription/",
  "attachments/",
];

/** The only headers that are passed on, beside the X-Smarter-* ones. */
const HEADERS = ["accept", "content-type"];

export type Chat = { apiPath: string; sessionKey: string };

/** The parts of a request that are sent: the platform's url and the api key are the extension's own. */
export type CheckedRequest = {
  path: string;
  headers: Record<string, string>;
  body?: Uint8Array;
};

/** Whether a JSON body names no chat session but the project's. */
function isOwnSession(body: Uint8Array | undefined, chat: Chat): boolean {
  if (!body?.length) return true;
  try {
    const json: unknown = JSON.parse(new TextDecoder().decode(body));
    if (!isRecord(json)) return false;
    return (
      json.session_key === undefined || json.session_key === chat.sessionKey
    );
  } catch {
    return false;
  }
}

/** Check a request of the webview's, and return what to send. It throws for any request but the chat's. */
export function checkChatRequest(
  request: ChatRequest,
  chat: Chat,
): CheckedRequest {
  // the platform's own name for its host may differ from the url that the person entered, so only the path counts.
  const url = new URL(request.url);
  const route = url.pathname.startsWith(chat.apiPath)
    ? url.pathname.slice(chat.apiPath.length)
    : undefined;
  const sessions = url.searchParams.getAll("session_key");
  if (
    request.method.toUpperCase() !== "POST" ||
    route === undefined ||
    !ROUTES.includes(route) ||
    sessions.length !== 1 ||
    sessions[0] !== chat.sessionKey
  )
    throw new Error("This isn't a request of the project's chat.");
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(request.headers)) {
    const lower = name.toLowerCase();
    if (HEADERS.includes(lower) || lower.startsWith("x-smarter-"))
      headers[lower] = value;
  }
  // files are uploaded as a form, and everything else is JSON.
  if (route !== "attachments/" && !isOwnSession(request.body, chat))
    throw new Error("This isn't a request of the project's chat session.");
  return { path: url.pathname + url.search, headers, body: request.body };
}
