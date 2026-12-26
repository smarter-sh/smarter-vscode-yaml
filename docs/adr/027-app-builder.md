# ADR-027: App Builder in the Sidebar

## Status

Accepted

Carries out the platform's [ADR-057: App Builder Works in VS Code Through a Versioned API](https://github.com/smarter-sh/smarter/blob/main/docs/source/adr/057-app-builder-in-vscode.rst). It extends the scope of ADR-001, and changes the VS Code version of ADR-018, the single bundle of ADR-011, and the dependencies of ADR-016.

## Context

App Builder is the assistant of the Smarter platform that designs an app in a conversation, and writes its manifests. People who work in VS Code had to talk with it in a browser and keep a terminal open for the folder. The extension already has the platform, the api key and the manifests' language features. What App Builder says is written by an LLM, and is shown as HTML.

## Decision

- **A webview in the secondary sidebar** (`secondarySidebar`, which VS Code has since 1.106) shows the person's projects and one project's conversation. `engines.vscode` and `@types/vscode` are `1.106.0`. The conversation is the platform's own chat component, `@smarter.sh/ui-chat`, with React.
- **The webview only displays.** `src/webview` receives a state, and sends actions and the chat's requests (`src/core/appBuilder/protocol.ts`). It has no api key, and its content security policy forbids the network.
- **The extension checks each of the chat's requests** (`src/core/appBuilder/chatRequest.ts`): a `POST` to one of the chat's routes, for the open project's session. It sends the request to the selected platform, with the key, and refuses redirects.
- **An action that changes something asks in VS Code's own dialogs**: applying lists the manifests, and a Secret's value is typed into an input box, so it never reaches the webview.
- **The smarter cli does all of the work in the folder.** The extension runs `smarter app connect --json_lines`, passes the key in `SMARTER_API_KEY`, and ends it by closing its input. `smarterYaml.cliPath` is a setting of the computer, never of a workspace.
- **Restricted Mode is supported, with limits.** The extension connects no folder, and a workspace's `smarterYaml.rootUrl` is ignored, because it would decide where the api key is sent.
- **The webview is a second bundle**, `dist/webview/`, split into chunks, so that Mermaid is loaded only for a diagram.
- **The project is followed through the platform's events**, and read every few seconds without them. A hidden sidebar does neither.

## Alternatives Considered

- The web console's page in the webview, or its internal api. See the platform's ADR-057.
- Messages in the webview for confirmations. A script that got into the page could answer them itself.
- The api key in the webview, which the chat component accepts. It would be within reach of the same script.

## Consequences

- **Positive:**
  - App Builder works beside the files that it writes.
  - A new feature of the chat component arrives with a dependency update.
- **Negative:**
  - The package is about 1.8 MB, most of which is the webview's bundle.
  - VS Code 1.105 and older, and editors built on them, keep the extension's last version for them.
  - A platform without `/api/v1/app-builder/` shows a message instead of App Builder.
  - Voice input is off, because a webview can't be relied on to reach the microphone.

## Related ADRs

- [ADR-001: Scope and Purpose of the Extension](001-scope.md)
- [ADR-009: Api Keys](009-api-keys.md)
- [ADR-011: One Bundle](011-bundling.md)
- [ADR-017: Security](017-security.md)
- [ADR-018: Supported VS Code Versions](018-vscode-versions.md)
