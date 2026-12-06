# ADR-021: A View of the Platform's Resources

## Status

Accepted

## Context

**Smarter: Open Resource from Platform...** found a resource through two quick picks: a kind, then a name. To see what a platform holds, or to deploy, undeploy or delete a resource without its manifest open, there was nothing to browse. The cli api's `resources` lists the kinds, with whether each deploys, and `get` lists the resources of a kind. `get`'s items differ by kind: most have a `name`, a Provider's are whole manifests (`metadata.name`), a User's have a `username`, and some carry values that an editor must not show, such as a Secret's `encryptedValue`.

## Decision

- A **Smarter** view container in the activity bar holds a **Resources** tree: the kinds, sorted, and under each the resources that `get` returns, read when the kind is expanded and again on refresh.
- The view never prompts. Without an api key it is empty, and its welcome content offers **Set API Key** and **Select Platform**. A failed request is an error item in the tree and a line in the log, not a notification.
- A resource shows only well-known fields: its name, description, whether it is deployed, and when it changed (`src/core/resources.ts`). A resource is named by `name`, else `metadata.name`, else `username`. Items without any are counted ("8 without a name, not shown"), because `describe` couldn't find them.
- Clicking a resource opens its manifest (`describe`). Its context menu copies its name, deploys and undeploys it for the kinds that `resources` marks deployable, and deletes it. These are the existing commands, with their confirmations (ADR-008): they accept a view item as well as a file.
- The view refreshes after a write from any command, and when the platform or its api key changes.

## Alternatives Considered

- A view in the Explorer. It needs no icon, but it competes with the workspace's files for space.
- Load every kind's resources at once. One request per kind on every refresh, for kinds the user never opens.
- Show every field of an item. Its fields differ by kind, and some are secrets.

## Consequences

- **Positive:**
  - A platform's resources can be browsed, opened and managed without a terminal or a manifest file.
- **Negative:**
  - A kind whose `get` items lack the name that `describe` takes can't be listed. On the platform today these are Account (its items have `accountNumber`, and `describe` looks it up by `name`) and Prompt (chat sessions without a name).

## Related ADRs

- [ADR-008: Writes Go Through the Cli Api, After Confirmation](008-writes-through-cli-api.md)
- [ADR-009: Api Keys](009-api-keys.md)
- [ADR-019: Error Handling](019-error-handling.md)
