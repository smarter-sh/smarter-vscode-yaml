# ADR-026: Tools for AI Assistants

## Status

Accepted

## Context

More and more manifests are written with an AI assistant in the editor, e.g. Copilot's agent mode. Without help, an assistant guesses at a kind's keys, can't check what it wrote, and invents the names of the Secrets, connections and plugins that a manifest refers to. VS Code lets an extension offer an assistant tools (`contributes.languageModelTools`, `vscode.lm.registerTool`), which any chat extension that uses VS Code's tools api can call. The extension already has what such tools need: the schemas and examples, the validator, and the platform's client.

## Decision

- Four tools, all of which only read:
  - **`smarter_validateManifest`** (`#smarterValidate`): validates a manifest, given as text, as a file, or the active editor's, against its kind's JSON Schema, and with `onPlatform`, with the platform's own `validate`. It returns each problem with its line and column, in the order of the text.
  - **`smarter_getKind`** (`#smarterKind`): lists the kinds with their descriptions, or returns a kind's description, documentation url and example manifest, and, only when asked, its JSON Schema, which can be 50 KB.
  - **`smarter_listResources`** (`#smarterResources`): the names, descriptions and deployment of a kind's resources on the platform, so that a manifest refers to names that exist.
  - **`smarter_describeResource`** (`#smarterDescribe`): a resource's manifest, with its secret values masked by the platform.
- **No tool writes.** Apply, deploy, undeploy and delete stay with the user, behind the confirmations of ADR-008: an assistant proposes a manifest, and the user applies it.
- A tool that reads from the platform asks the user first, naming the platform, since what it reads goes to the assistant's model. Without an api key it fails with a message that asks the user to run **Smarter: Set API Key**, rather than prompting.
- Results are short plain text with Markdown code blocks (`src/core/tools.ts`), written for a model to act on: counts, then one line per problem or resource.
- The tools' descriptions in `package.json` say when to use them, e.g. to validate after every change and fix each error, because an assistant picks tools by their descriptions.

## Alternatives Considered

- A chat participant (`@smarter`). It is one more assistant, with its own model, rather than help for the one the user already works with.
- An MCP server. Usable outside VS Code, but a separate process, without the editor's files, settings and api key.
- Tools that apply or deploy, with a confirmation. An assistant in a loop can apply many manifests quickly, and deploy creates billable infrastructure: the user does that.

## Consequences

- **Positive:**
  - An assistant writes manifests from the platform's own examples, checks them, and fixes what the validation reports.
  - Names that a manifest refers to come from the platform, not from the model.
- **Negative:**
  - The tools need a chat extension that calls VS Code's tools; without one they are unused.
  - What a platform tool reads, e.g. resource names and descriptions, is sent to the assistant's model provider.

## Related ADRs

- [ADR-008: Writes Go Through the Cli Api, After Confirmation](008-writes-through-cli-api.md)
- [ADR-009: Api Keys](009-api-keys.md)
- [ADR-017: Security](017-security.md)
- [ADR-025: Snippets from the Example Manifests](025-example-snippets.md)
