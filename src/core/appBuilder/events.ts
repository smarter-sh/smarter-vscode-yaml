/** Reading a stream of Server-Sent Events, which Node.js has no EventSource for. */
import type { AppEvent } from "../api";
import { isRecord } from "../yamlDoc";

export type ServerSentEvent = { event: string; data: string };

/** The events of a stream, as they arrive. Comments, e.g. keepalives, are left out. */
export async function* serverSentEvents(
  chunks: AsyncIterable<Uint8Array>,
): AsyncGenerator<ServerSentEvent> {
  const decoder = new TextDecoder();
  let text = "";
  let event = "";
  let data: string[] = [];
  for await (const chunk of chunks) {
    text += decoder.decode(chunk, { stream: true });
    const lines = text.split(/\r?\n/);
    // the last line may go on in the next chunk.
    text = lines.pop() ?? "";
    for (const line of lines) {
      if (line === "") {
        if (data.length)
          yield { event: event || "message", data: data.join("\n") };
        event = "";
        data = [];
      } else if (line.startsWith("event:")) {
        event = line.slice("event:".length).trim();
      } else if (line.startsWith("data:")) {
        data.push(line.slice("data:".length).replace(/^ /, ""));
      }
    }
  }
}

/** An event of a project, or undefined if the text isn't one. */
export function parseAppEvent(data: string): AppEvent | undefined {
  try {
    const json: unknown = JSON.parse(data);
    if (!isRecord(json) || typeof json.kind !== "string") return undefined;
    return json as unknown as AppEvent;
  } catch {
    return undefined;
  }
}
