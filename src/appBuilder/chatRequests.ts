/**
 * Send Smarter Chat's requests for the webview, which has no api key and no access to the network. Each is
 * checked first (src/core/appBuilder/chatRequest.ts), and its response is passed on as it arrives.
 */
import type { SmarterApi } from "../core/api";
import { Chat, checkChatRequest } from "../core/appBuilder/chatRequest";
import type { ChatRequest, HostMessage } from "../core/appBuilder/protocol";
import { log } from "../log";

/** The response headers that Smarter Chat reads. */
const RESPONSE_HEADERS = ["content-type"];

export class ChatRequests {
  private readonly running = new Map<number, AbortController>();

  constructor(private readonly post: (message: HostMessage) => void) {}

  async send(
    id: number,
    request: ChatRequest,
    api: SmarterApi,
    chat: Chat,
  ): Promise<void> {
    const controller = new AbortController();
    this.running.set(id, controller);
    let error: string | undefined;
    try {
      const { path, headers, body } = checkChatRequest(request, chat);
      const response = await api.stream(path, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
      const passedOn: Record<string, string> = {};
      for (const name of RESPONSE_HEADERS) {
        const value = response.headers.get(name);
        if (value) passedOn[name] = value;
      }
      const { status, statusText } = response;
      this.post({
        type: "response",
        id,
        status,
        statusText,
        headers: passedOn,
      });
      if (response.body)
        for await (const data of response.body)
          this.post({ type: "chunk", id, data: data as Uint8Array });
    } catch (reason) {
      error = reason instanceof Error ? reason.message : String(reason);
      if (!controller.signal.aborted)
        log.warn(`A request of App Builder's chat failed: ${error}`);
    }
    this.running.delete(id);
    this.post({ type: "end", id, error });
  }

  abort(id: number): void {
    this.running.get(id)?.abort();
  }

  /** End every request, e.g. because the project was closed. */
  abortAll(): void {
    for (const controller of this.running.values()) controller.abort();
  }
}
