# ADR-020: Compare a Manifest with the Platform Before Applying It

## Status

Accepted

## Context

Apply's confirmation (ADR-008) named the kind, the resource and the platform, but not what applying would do. A manifest may be older than the resource it updates: someone changed the resource in the web console, or applied another copy of the manifest. Applying it then reverts their change, and nothing in the editor said so. The cli api's `describe` returns the resource's manifest as the platform has it, and a 404 when there is no such resource.

## Decision

- **Smarter: Compare with Platform** reads the resource with `describe` and opens VS Code's diff editor: the platform's manifest on the left, read-only, and the manifest on the right. A file that holds one manifest is diffed as itself, so it can be edited in the diff editor. A manifest in a multi-document file is diffed as a read-only copy of its own text.
- The platform's side is laid out like the manifest: its keys in the manifest's order, its own keys after them, and without `status`, so that the diff shows what differs rather than how it is ordered.
- Before Apply, the extension reads the resource and lists in the confirmation the fields that applying changes (`~`) or adds (`+`), with a **Show Changes** button that opens the diff. A resource that doesn't exist is reported as one that apply creates. The `smarterYaml.compareBeforeApply` setting turns the extra request off.
- Fields that only the platform has are counted, not listed. Most are defaults that the manifest leaves out, and listing them would bury the real changes.
- A comparison that fails (a timeout, a permission error) doesn't block Apply: the confirmation says so, and the user decides.
- The comparison is `src/core/compare.ts`, so it is unit tested without VS Code (ADR-005). A null, an empty list or mapping and a missing key are the same, as they are to Pydantic, and a YAML 1.1 date equals the platform's ISO date (ADR-006).
- The platform masks a secret's value in `describe` (asterisks, then its last four characters). A masked value equals a manifest's value that ends with those characters, and differs from one that doesn't. The diff editor still shows the masked text.

## Alternatives Considered

- A text diff of the manifest and `describe`'s YAML, without aligning keys. Every reordered key would show as a change.
- A dry run of apply on the platform. The cli api has none, and `validate` doesn't compare with the stored resource.
- Compare only on request. The confirmation is where the information is needed.

## Consequences

- **Positive:**
  - Apply says what it is about to change, and whether the resource is new.
  - The diff makes drift between a repository's manifests and the platform visible.
- **Negative:**
  - One more request before each Apply, which can be turned off.
  - Fields that the platform computes, such as a generated url, may show as differences.

## Related ADRs

- [ADR-005: A Core Without VS Code](005-core-without-vscode.md)
- [ADR-006: Read YAML as the Platform Does](006-yaml-parity.md)
- [ADR-008: Writes Go Through the Cli Api, After Confirmation](008-writes-through-cli-api.md)
