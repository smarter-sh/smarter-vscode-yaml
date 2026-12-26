/** The webview's side of the messages with the extension (src/core/appBuilder/protocol.ts). */
import type {
  Action,
  AppBuilderState,
  HostMessage,
  WebviewMessage,
} from "../core/appBuilder/protocol";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const vscode = acquireVsCodeApi();

function post(message: WebviewMessage): void {
  vscode.postMessage(message);
}

/** Ask the extension for something that only it can do. */
export function act(action: Action): void {
  post({ type: "action", action });
}

type Pending = {
  resolve: (response: Response) => void;
  reject: (error: Error) => void;
  body?: ReadableStreamDefaultController<Uint8Array>;
};

const pending = new Map<number, Pending>();
let lastId = 0;

/** The statuses whose responses can't have a body. */
const WITHOUT_BODY = [204, 205, 304];

/** Receive the extension's messages, and call back with each new state. */
export function listen(onState: (state: AppBuilderState) => void): () => void {
  const receive = ({ data: message }: MessageEvent<HostMessage>) => {
    if (message.type === "state") {
      onState(message.state);
      return;
    }
    const request = pending.get(message.id);
    if (!request) return;
    if (message.type === "response") {
      const { status, statusText, headers } = message;
      const body = WITHOUT_BODY.includes(status)
        ? null
        : new ReadableStream<Uint8Array>({
            start: (controller) => {
              request.body = controller;
            },
            cancel: () => {
              pending.delete(message.id);
              post({ type: "abort", id: message.id });
            },
          });
      request.resolve(new Response(body, { status, statusText, headers }));
    } else if (message.type === "chunk") {
      request.body?.enqueue(message.data);
    } else {
      pending.delete(message.id);
      if (message.error === undefined) {
        request.body?.close();
      } else {
        // fetch() rejects with a TypeError too when the network fails.
        const error = new TypeError(message.error);
        request.reject(error);
        request.body?.error(error);
      }
    }
  };
  window.addEventListener("message", receive);
  post({ type: "ready" });
  return () => window.removeEventListener("message", receive);
}

/** What Smarter Chat calls in place of fetch(): the extension sends the request, with the api key. */
export const fetchThroughExtension: typeof fetch = async (input, init) => {
  // a Request reads every form of body, and knows a form's content type.
  const request = new Request(input, init);
  const signal = init?.signal;
  signal?.throwIfAborted();
  const bytes = new Uint8Array(await request.arrayBuffer());
  const id = ++lastId;
  return new Promise<Response>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    signal?.addEventListener("abort", () => {
      const waiting = pending.get(id);
      if (!waiting) return;
      pending.delete(id);
      const error = new DOMException("The request was aborted.", "AbortError");
      waiting.reject(error);
      waiting.body?.error(error);
      post({ type: "abort", id });
    });
    post({
      type: "request",
      id,
      request: {
        url: request.url,
        method: request.method,
        headers: Object.fromEntries(request.headers),
        body: bytes.length ? bytes : undefined,
      },
    });
  });
};
