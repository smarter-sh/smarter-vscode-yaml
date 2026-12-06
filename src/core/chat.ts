/**
 * Reading the cli api's logs and prompt responses, which hold their useful part a few levels down,
 * and a chat's transcript as Markdown.
 */
import type { CliPrompt } from "./api";
import { isRecord } from "./yamlDoc";

/**
 * A logs response's log lines. Kinds that have logs, e.g. an LLMHost, return them as data.logs;
 * the others answer with a message and no data.
 */
export function logText(response: unknown): string | undefined {
  const data = isRecord(response) ? response.data : undefined;
  const logs = isRecord(data) ? data.logs : undefined;
  if (typeof logs === "string") return logs.trim() ? logs : undefined;
  if (Array.isArray(logs) && logs.length)
    return logs.map((line) => String(line)).join("\n");
  return undefined;
}

/** A message's text: a string, or the text parts of a list of parts. */
function contentText(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((part) =>
        isRecord(part) && typeof part.text === "string" ? part.text : "",
      )
      .filter(Boolean)
      .join("\n");
  return undefined;
}

/**
 * The completion's body. The cli api decodes it from the chat api's JSON string; a journal entry
 * keeps the string. Both are read.
 */
function completionBody(prompt: CliPrompt): Record<string, unknown> {
  const data: unknown = prompt.response?.data;
  let body = isRecord(data) ? data.body : undefined;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body) as unknown;
    } catch {
      body = undefined;
    }
  }
  return isRecord(body) ? body : {};
}

/**
 * The LLMClient's reply: the last assistant message with text in Smarter's messages, which follow
 * the tool calls, else the completion's first choice.
 */
export function replyText(prompt: CliPrompt): string | undefined {
  const body = completionBody(prompt);
  const smarter = isRecord(body.smarter) ? body.smarter : {};
  const messages = Array.isArray(smarter.messages) ? smarter.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message: unknown = messages[i];
    if (!isRecord(message) || message.role !== "assistant") continue;
    const text = contentText(message.content);
    if (text?.trim()) return text;
  }
  const choices = Array.isArray(body.choices) ? body.choices : [];
  const first: unknown = choices[0];
  const message =
    isRecord(first) && isRecord(first.message) ? first.message : undefined;
  const text = contentText(message?.content);
  return text?.trim() ? text : undefined;
}

/** The chat session that a prompt used, to continue it with the next one. */
export function sessionKeyOf(prompt: CliPrompt): string | undefined {
  const key: unknown = prompt.request?.session_key;
  return typeof key === "string" && key ? key : undefined;
}

export type ChatTurn = { prompt: string; reply: string };

/** A chat's transcript, as Markdown. */
export function transcript(
  llmclient: string,
  host: string,
  turns: ChatTurn[],
): string {
  const lines = [`# Chat with ${llmclient}`, "", `On ${host}.`, ""];
  for (const turn of turns) {
    lines.push(
      "## You",
      "",
      turn.prompt,
      "",
      `## ${llmclient}`,
      "",
      turn.reply,
      "",
    );
  }
  return lines.join("\n");
}
