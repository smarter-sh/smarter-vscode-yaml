# ADR-024: Logs, Status, Chat and the Journal

## Status

Accepted

## Context

The cli api has operations that the extension didn't use: `logs` (a resource's logs), `status` (the platform's infrastructure and compute) and `prompt` (a message to an LLMClient, with its chat completion). The journal's REST api (`GET /api/v1/journal/`) lists the account's api requests, each with its request and response. Without them, checking that an applied LLMClient answers, or why an apply failed an hour ago, meant leaving the editor.

Their responses hold the useful part a few levels down, and not always as the contract says:

- `logs` is typed as a message-only response, but the kinds that have logs, e.g. an LLMHost, return them as `data.logs`. The others, e.g. an LLMClient, answer with a message and no data.
- `prompt`'s chat completion is the Smarter Chat api's version 1 body: the reply is the last assistant message of `smarter.messages`, after any tool calls, and the completion's first choice otherwise. The cli api decodes the body; a journal entry keeps it as a JSON string.

## Decision

- **Smarter: Show Resource Logs** reads `logs` for the open manifest or a resource of the Smarter view, and opens `data.logs` in a read-only editor. A response without logs says so.
- **Smarter: Show Platform Status** opens the platform's `version` and `status` as read-only YAML.
- **Smarter: Chat with LLMClient...** chats with the open LLMClient manifest's resource, a view item's, or one picked from the platform. Each message is typed in an input box, and the conversation is a read-only Markdown document beside the editor. The platform keeps the session under a uid: VS Code's anonymous `machineId`, sent only to the platform the user chose. The next message continues the session with its `session_key`; running the command again offers to continue it or start a new one. An LLMClient manifest has a Chat code lens.
- **Smarter: Show Journal...** lists the 50 newest journal entries in a quick pick, and opens the one picked, with its request and response, as read-only JSON. The journal is read with `GET`, the only REST api that the extension calls, and only to read (ADR-008).
- The response parsing is `src/core/chat.ts`, tested with the shape of a real response from the local platform's journal. Nothing here changes a resource, so there is no confirmation. A chat message does cost an LLM request on the platform's provider account, as it does in the web console.

## Alternatives Considered

- A webview chat panel. A richer chat, but a web page to build, secure and keep accessible, for a feature whose job is a quick check after an apply.
- A chat participant in VS Code's Chat view. It needs a chat extension that the user may not have, and its LLM is not the LLMClient being tested.
- Logs in an output channel. One channel would mix the logs of different resources.

## Consequences

- **Positive:**
  - Apply, then chat with the LLMClient, read its logs or find the failed request in the journal, without leaving the editor.
- **Negative:**
  - The chat is plain: no streaming, attachments or tool details.
  - Logs exist only for the kinds that the platform implements them for.

## Related ADRs

- [ADR-008: Writes Go Through the Cli Api, After Confirmation](008-writes-through-cli-api.md)
- [ADR-019: Error Handling](019-error-handling.md)
- [ADR-021: A View of the Platform's Resources](021-resources-view.md)
