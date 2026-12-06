# ADR-022: References Between Manifests

## Status

Accepted

## Context

Manifests refer to each other by name: an ApiPlugin's `spec.connection` names an ApiConnection, an LLMClient's `spec.guardrails` and `spec.plugins` name Guardrails and plugins, and many kinds name a Secret that holds a credential. A misspelled or missing name passes JSON Schema validation and fails only when the manifest is applied, or later, when the resource is used. And renaming a resource meant finding every manifest that names it by hand.

The schemas don't mark these fields in a machine-readable way. Their descriptions do, in consistent wording: "the name of an existing ApiConnection", "the name of the Smarter Secret", "the names of the Guardrails".

## Decision

- **The reference fields come from the schemas' descriptions** (`src/core/references.ts`): a field whose description says "name(s) of" followed by a kind refers to that kind. "first name of the User" is not a reference, nor a field that names the manifest's own kind, nor a `status` or `metadata` field. Two fields worded otherwise are listed by hand: an LLMClient's `spec.plugins`, which names any plugin kind, and a SqlPlugin's `spec.connection`, whose description says "SqlConnector". A unit test lists every reference field of the bundled schemas, so a change in the platform's wording shows up in a contract sync.
- **The workspace's manifests are indexed**: every `*.yaml` and `*.yml` file with a Smarter manifest, outside `node_modules`, `.git`, build and virtual environment folders, up to 5,000 files of at most 1 MB. A file watcher and the edits of open documents keep the index current.
- **Go to Definition** on a name opens the manifest in the workspace that defines it. If none does, and there is an api key, it opens the platform's manifest of the resource (`describe`), read-only.
- **Find All References** and **Rename Symbol** work on a manifest's `metadata.name` and on the names that refer to it, across the workspace. Rename changes manifests only: applying a renamed manifest creates a resource with the new name, and the old one stays on the platform until it is deleted.
- **A name that nothing defines is a warning**, "No Secret named 'x' in the workspace or on ubc.smarter.sh.", in its own diagnostic collection. It is reported only when the platform's names of the kind could be read (`get`, with the api key, without a prompt, cached for five minutes, and refreshed after a write). Without them, a name missing from the workspace may well be on the platform, and a warning would be a guess. The `smarterYaml.checkReferences` setting turns the warning off.

## Alternatives Considered

- A hand-written table of reference fields. Exact, but it falls behind the platform silently, against ADR-003.
- Warn on names missing from the workspace alone. Most workspaces hold a few manifests of a platform's many resources, so most warnings would be wrong.
- Ask the platform's `validate`. It checks one manifest's own fields, and doesn't say which other resources it names.

## Consequences

- **Positive:**
  - A misspelled or missing Secret, connection, plugin or Guardrail is found before apply.
  - Renaming a resource updates every manifest that names it.
- **Negative:**
  - A reference whose description doesn't use the wording is missed until it is added to the hand-written list, or the platform's description is fixed.
  - The first check of a kind costs one `get` request per kind.
  - A corpus scan of the Smarter repositories' 522 manifest files found 23 names that nothing defines. All are real: docs examples whose Secrets the reader creates, and test fixtures whose Secrets the tests create.

## Related ADRs

- [ADR-003: The Platform's Contract Is the Source](003-contract.md)
- [ADR-007: Two Kinds of Diagnostics](007-diagnostics.md)
- [ADR-009: Api Keys](009-api-keys.md)
