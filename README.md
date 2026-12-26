# Smarter for VS Code

![Test Status](https://github.com/smarter-sh/smarter-vscode-yaml/actions/workflows/test.yml/badge.svg?branch=main)
[![VS Marketplace](https://vsmarketplacebadges.dev/version-short/Querium.smarter-manifest.svg)](https://marketplace.visualstudio.com/items?itemName=Querium.smarter-manifest)
[![Installs](https://vsmarketplacebadges.dev/installs-short/Querium.smarter-manifest.svg)](https://marketplace.visualstudio.com/items?itemName=Querium.smarter-manifest)
[![Latest Release](https://img.shields.io/github/v/release/smarter-sh/smarter-vscode-yaml?label=release)](https://github.com/smarter-sh/smarter-vscode-yaml/releases)
[![Docs](https://img.shields.io/badge/Read%20the%20Docs-smarter.sh-blue?logo=readthedocs)](https://docs.smarter.sh/en/latest/smarter-framework/vs-code-extension.html)
[![Website](https://img.shields.io/badge/official%20web%20site-smarter.sh-blue?logo=google-chrome)](https://smarter.sh)
[![License: GNU AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Slack](https://img.shields.io/badge/Slack-The%20Smarter%20Project-4A154B?logo=slack&logoColor=white)](https://join.slack.com/t/thesmarterproject/shared_invite/zt-4f0t6v46q-e2c5Of4hS4fBr_XwfQARCw)

A [Visual Studio Code extension](https://marketplace.visualstudio.com/items/?itemName=Querium.smarter-manifest) for [Smarter](https://smarter.sh), the platform for building and teaching AI applications without code. Design an app in a conversation with [App Builder](#app-builder), in the sidebar, and write Smarter manifests with validation, completion and help: the YAML files that declare Smarter resources such as LLMClients, Plugins, Guardrails, Secrets and Custom Domains. Any YAML file whose `apiVersion` is `smarter.sh/v1` is a manifest:

```yaml
apiVersion: smarter.sh/v1
kind: Secret
metadata:
  name: openai_api_key
  description: The OpenAI API key of the support LLMClient.
  version: 1.0.0
spec:
  config:
    value: sk-xxxx
```

## Features

### App Builder

Describe the AI app that you want, and App Builder designs it with you and writes its manifests. It is in the right sidebar: run **Smarter: Open App Builder**. Your apps are the same ones as in the web console, so a conversation that you start in one goes on in the other.

- **Connect a folder** to have the app's files on your computer. What App Builder writes appears there, and what you change reaches App Builder. This needs the [smarter cli](https://docs.smarter.sh/en/latest/smarter-framework/smarter-cli.html). App Builder runs a command there only if a rule in the folder's `.claude/settings.local.json` allows it, or you do in the conversation.
- **Follow the work**: the plan of App Builder's team and how far it is, the app's design document, and each manifest's state on the platform.
- **Apply** the app's manifests to your platform, after you confirm.
- **Enter a Secret** that the app needs in an input box. It goes to your platform encrypted, and App Builder never sees it.

It needs VS Code 1.106 or later, an API key, and a platform that has App Builder. In a workspace that you don't trust (Restricted Mode), you can talk with App Builder, but it connects no folder. Each message costs an LLM request on the platform, as in the web console.

### Validation as you type

Each manifest is validated against its kind's JSON Schema, which the platform generates from the same Pydantic models that `smarter apply` validates with. Problems are underlined at the exact key or value they are about:

- YAML syntax errors, and values of the wrong type, e.g. `metadata.description: Must be string or null.`
- missing required keys, e.g. `Missing required key 'version' in metadata.`
- values outside their allowed set, e.g. `Must be one of: "hour", "day", "week", "month".`
- unknown kinds and misspelled keys, with a suggestion: `Unknown key 'descripton' in metadata. Did you mean 'description'?` The platform ignores most unknown keys, so a misspelled setting would otherwise be silently dropped.

YAML is read the way the platform reads it (YAML 1.1, as PyYAML does), so `postalCode: 02139` is a string here too, and a date such as `2026-12-31` is accepted where Pydantic accepts it. A file can hold several manifests, separated by `---`.

### Outline and folding

The Outline view, the breadcrumbs above the editor and **Go to Symbol in Editor** (`Ctrl+Shift+O`, `Cmd+Shift+O` on macOS) show each manifest of a file by its name and kind, with its keys below it. Each manifest of a multi-document file folds on its own, as does every mapping and list.

### Links between manifests

Manifests refer to each other by name: an ApiPlugin's `spec.connection` names an ApiConnection, an LLMClient's `spec.guardrails` and `spec.plugins` name Guardrails and plugins, and many kinds name the Secret that holds a credential. On such a name, or on a manifest's `metadata.name`:

- **Go to Definition** (`F12`) opens the manifest in your workspace that defines it, or, if none does, the platform's manifest of the resource, read-only.
- **Find All References** (`Shift+F12`) lists every manifest in the workspace that names it.
- **Rename Symbol** (`F2`) renames the resource and every reference to it in the workspace. On the platform, applying the renamed manifest creates a new resource: delete the old one yourself.

A name that no manifest in the workspace defines, and that the platform doesn't have, is a warning: `No Secret named 'openai_key' in the workspace or on ubc.smarter.sh.` The platform's names are read with your API key. Without one, the extension can't tell, and says nothing.

### Quick fixes

Press `Ctrl+.` (`Cmd+.` on macOS) on a problem to fix it: rename a misspelled key or kind, pick one of a value's allowed choices, or add a missing required key.

### Completion and help

- Completion of the keys that the mapping at the cursor may have, required keys first, laid out for their type: a nested mapping opens on the next line, and a key with a fixed set of values offers them as choices.
- Completion of values: `kind`, `apiVersion`, enums and booleans.
- Hover over a key for its type, whether it is required, its description and default. Hover over the kind for a link to its documentation.
- Whole blocks from the kind's example manifest: completing a key also offers, e.g., `apiData (example)` or `prompt (example)`, the key with the example's block, each value a tab stop to fill in. After `- ` in a list of mappings, such as an ApiPlugin's parameters, it offers a new item from the example.
- In an empty YAML file, type `smarter` to insert the example manifest of any kind.

### Work with your Smarter installation

With an API key, the extension runs the Smarter cli api's commands for the manifest in the editor:

| Command (Command Palette, `Smarter:`) | What it does                                                                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Validate Manifest on Platform**     | Validates the manifest with the platform's own validation, as `apply` would, without saving it. Finds what a JSON Schema can't, such as a field that depends on another. |
| **Apply Manifest**                    | Creates the resource, or updates it to match the manifest, after you confirm. The confirmation lists the fields that applying changes, with **Show Changes** for a diff. |
| **Compare with Platform**             | Opens a diff of the resource as the platform has it and the manifest in the editor.                                                                                      |
| **Deploy / Undeploy Resource**        | Deploys or undeploys the manifest's resource, for the kinds that deploy.                                                                                                 |
| **Delete Resource**                   | Deletes the manifest's resource, after you confirm.                                                                                                                      |
| **Show Resource Logs**                | Opens the logs of the manifest's resource, for the kinds that have them, e.g. an LLMHost.                                                                                |
| **Chat with LLMClient...**            | Chats with an LLMClient: type each message in an input box, and read the conversation beside the editor.                                                                 |
| **Show Platform Status**              | Opens the platform's version, infrastructure and compute.                                                                                                                |
| **Show Journal...**                   | Lists your account's 50 newest api requests, and opens one with its request and response.                                                                                |
| **Open Resource from Platform...**    | Picks a kind and a resource, and opens its manifest in a new editor.                                                                                                     |
| **Open App Builder**                  | Opens [App Builder](#app-builder) in the right sidebar.                                                                                                                  |
| **New App...**                        | Creates an app, and opens its conversation with App Builder.                                                                                                             |
| **Show All Apps**                     | Closes the open app, and lists yours.                                                                                                                                    |
| **Rename App...**                     | Renames the open app.                                                                                                                                                    |
| **Open App Builder in Web Console**   | Opens the app's page in your browser, e.g. for its architecture or to delete it.                                                                                         |
| **Refresh App Builder**               | Reads the app, or the list of apps, again.                                                                                                                               |
| **Get Started**                       | Opens a walkthrough of the extension: choosing a platform, the API key, a first manifest, validating, comparing, applying and the Smarter view.                          |
| **New Manifest...**                   | Opens a new manifest of any kind, from the platform's example.                                                                                                           |
| **Open Documentation for This Kind**  | Opens the kind's page on [docs.smarter.sh](https://docs.smarter.sh).                                                                                                     |
| **Select Platform...**                | Switches between production, a local development platform, or any other url.                                                                                             |
| **Set API Key... / Remove API Key**   | Saves or removes the API key for the current platform.                                                                                                                   |
| **Show Account (whoami)**             | Shows the user and account of the API key.                                                                                                                               |
| **Reload Schemas**                    | Reads the schemas again, e.g. after the platform is upgraded.                                                                                                            |

Validate, Apply, Compare, the kind's docs and, for an LLMClient, Chat are also links above each manifest, and the status bar shows which platform the extension talks to.

### Smarter Resources

The **Smarter** view in the activity bar lists the platform's resources by kind, read with your API key when you expand a kind. Click a resource to open its manifest in a new editor. Its context menu copies its name, shows its logs, chats with an LLMClient, deploys or undeploys it (for the kinds that deploy) and deletes it, after you confirm. A deployed resource shows a cloud icon. The view's toolbar refreshes it, switches platforms, and shows the platform's status and journal.

A chat sends each message to the platform's `prompt` api, which keeps the conversation under VS Code's anonymous machine id, and costs an LLM request on the platform's provider account, as a chat in the web console does.

### AI assistants

The extension gives AI assistants in VS Code, such as GitHub Copilot in agent mode, tools to write correct manifests. In a chat, an assistant can use them by itself, or you can name one with `#`:

| Tool                | What the assistant gets                                                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `#smarterValidate`  | The problems of a manifest, with their lines, from its kind's schema and, if asked, from the platform's own validation. |
| `#smarterKind`      | The kinds, or a kind's description, documentation and example manifest, and its JSON Schema if asked.                   |
| `#smarterResources` | The names of a kind's resources on your platform, e.g. the Secrets and connections that a manifest refers to.           |
| `#smarterDescribe`  | The manifest of a resource on your platform, with its secret values masked.                                             |

The tools only read: applying, deploying and deleting stay with you. A tool that reads from your platform asks you first, and what it reads is sent to the assistant's model.

### API keys

API keys are kept in VS Code's secret storage (your operating system's keychain), one per platform. If you use the [smarter cli](https://github.com/smarter-sh/smarter-cli), you don't need to enter one: the extension uses the key that `smarter configure` saved in `~/.smarter/config.yaml` for the platform's environment (`local` for `http://localhost:9357`, `prod` otherwise, or `alpha`, `beta` and `next` for urls that start with them).

`SMARTER_CONFIG_FILE` names another file, as it does for the cli.

New to the extension? Run **Smarter: Get Started**, or open it from **Help > Welcome**, for a walkthrough of each step from a first manifest to the platform.

## Settings

| Setting                          | Default                  | Description                                                                                                                                                    |
| -------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `smarterYaml.rootUrl`            | `https://ubc.smarter.sh` | The Smarter installation's url, e.g. `http://localhost:9357` for a local development platform.                                                                 |
| `smarterYaml.schemaSource`       | `platform`               | `platform` reads each kind's schema from the platform, so it matches the version you apply to, and falls back to the bundled schemas. `bundled` works offline. |
| `smarterYaml.validateOnSave`     | `false`                  | Also validate on the platform when you save a manifest. Needs an API key.                                                                                      |
| `smarterYaml.compareBeforeApply` | `true`                   | Before Apply, read the resource from the platform and list the fields that applying changes.                                                                   |
| `smarterYaml.checkReferences`    | `true`                   | Warn about a name that refers to a resource that neither the workspace nor the platform has. Needs an API key.                                                 |
| `smarterYaml.unknownKeys`        | `warning`                | How to report a key that the schema doesn't declare: `warning`, `information` or `off`.                                                                        |
| `smarterYaml.codeLens`           | `true`                   | Show the Validate, Apply, Compare and docs links above each manifest.                                                                                          |
| `smarterYaml.requestTimeout`     | `10000`                  | Timeout of a request to the platform, in milliseconds.                                                                                                         |
| `smarterYaml.cliPath`            | `smarter`                | The path of the smarter cli, with which App Builder connects a folder. A setting of your computer: a workspace can't change it.                                |

The extension's log is in the **Output** panel, under **Smarter**.

## The Smarter api contract

The extension is built on the api contract that the Smarter Project publishes in [`smarter/smarter/apps/backoffice/api/v1/contract/`](https://github.com/smarter-sh/smarter/tree/main/smarter/smarter/apps/backoffice/api/v1/contract), and copies it into [`contract/`](contract/):

- `contract/sam/<Kind>.schema.json`: the JSON Schema of every kind, bundled with the extension for offline use. They are the same schemas that each platform serves at `/api/v1/cli/json-schema/<Kind>/`.
- `contract/sam/<Kind>.example.json`: an example manifest of every kind, for New Manifest and the `smarter` completions.
- `contract/openapi.json`: the OpenAPI document of the Smarter api, from which [`src/contract/openapi.d.ts`](src/contract/openapi.d.ts) is generated, so that the extension's api client is typed by the contract.

## Development

Requires Node.js 20 or later. If your shell sets `NODE_ENV=production`, npm skips devDependencies: install with `NODE_ENV=development npm install`.

```console
npm install
npm run build              # typecheck, and bundle src/ into dist/extension.js with esbuild
npm test                   # unit tests, with Node's test runner
npm run test:integration   # integration tests, in VS Code
npm run package            # build smarter-manifest-<version>.vsix
```

Press `F5` in VS Code to run the extension in an Extension Development Host.

`npm run test:integration` downloads VS Code. To use an installed one, set `VSCODE_EXECUTABLE_PATH`, e.g. `/Applications/Visual Studio Code.app/Contents/MacOS/Code`. Run it from a terminal outside VS Code, or unset `ELECTRON_RUN_AS_NODE`, which VS Code's integrated terminal may set.

After the platform's contract changes, copy it from a checkout of [smarter](https://github.com/smarter-sh/smarter), then regenerate the api types and run the tests:

```console
scripts/sync-contracts.sh ../smarter [git ref, e.g. origin/main]
npm run contract:types
npm test
```

The code is in `src/`: `webview/` is App Builder's page, which runs in a webview and is bundled separately, and `appBuilder/` is the extension's side of it. `core/` has the parts that don't depend on VS Code (YAML positions, schema navigation, validation, completion, the api client), which the unit tests in `test/` exercise, and the rest wires them into VS Code.
