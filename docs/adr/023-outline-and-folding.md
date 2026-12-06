# ADR-023: Outline and Folding of Manifests

## Status

Accepted

## Context

Without Red Hat's YAML extension, which this extension doesn't depend on (ADR-001), VS Code has no outline of a YAML file: the Outline view is empty, breadcrumbs show only the file, and Go to Symbol finds nothing. Folding is by indentation, which can't fold one manifest of a multi-document file. A manifest is often long, e.g. an LLMClient's styles or an ApiPlugin's parameters, and a file may hold several.

## Decision

- A document symbol provider gives each manifest of a file as a symbol named by its `metadata.name`, with its kind beside it, and its keys below it, at every depth. A list's items are named by their `name` key, as a plugin's parameters are, or by their value. A scalar shows its value, shortened. This serves the Outline view, breadcrumbs, sticky scroll and Go to Symbol in Editor (`Ctrl+Shift+O`).
- A folding range provider folds each manifest of a multi-document file, and each mapping and list that spans several lines. Both come from the parsed YAML (`src/core/outline.ts`), with each span's trailing whitespace trimmed, since a block's range ends after its last newline.
- Both act only on Smarter manifests. For other YAML, the folding provider returns nothing, and VS Code falls back to its indentation folding.

## Alternatives Considered

- Leave the outline to Red Hat's YAML extension. It names a manifest by its first key, not by its kind and name, and it is a second extension to install.
- Symbols for the top-level keys only. Breadcrumbs need every level to show where the cursor is.

## Consequences

- **Positive:**
  - A long file of manifests can be navigated by resource name, and folded by manifest.
- **Negative:**
  - With Red Hat's YAML extension installed too, the Outline view shows both outlines.
  - For a manifest, folding follows the YAML structure rather than indentation: a block of comments doesn't fold on its own.

## Related ADRs

- [ADR-001: Scope and Purpose of the Extension](001-scope.md)
- [ADR-005: A Core Without VS Code](005-core-without-vscode.md)
