# ADR-025: Snippets from the Example Manifests

## Status

Accepted

## Context

Key completion inserts one key, with an empty value or an empty block below it. Most of a manifest's typing is in its blocks: an ApiPlugin's `apiData` with its parameters and headers, a plugin's `prompt`, a Budget's `resources`. A user then completes key by key, or copies from the docs. The platform's contract has an example manifest of every kind (`contract/sam/<Kind>.example.json`), which New Manifest already uses (ADR-003), and which holds a realistic value for each of these blocks.

## Decision

- Completion of a key also offers, for each key the mapping doesn't have yet whose example value is a mapping or a list, **"<key> (example)"**: the key with the example's whole block, a tab stop on each value.
- In an empty item of a list of mappings, after `- `, it offers **"<list> item (example)"**: the example's item, e.g. a new parameter of an ApiPlugin.
- They come from the kind's example, as the schema store has it (the platform's, or the bundled copy), so they follow the platform. They are laid out as the platform's examples are: blocks indented by two, list items indented under their key, a multi-line string as a literal block.
- They are completion items of the extension's own provider (`src/core/snippets.ts`), not a `contributes.snippets` file: those would be offered in every YAML file, and couldn't know where the cursor is in a manifest.
- A unit test inserts every block of every example and parses it back, as PyYAML would read it, to the example's value.

## Alternatives Considered

- Hand-written snippets. They would fall behind the platform, against ADR-003, and there would be few of them.
- Snippets from the JSON Schema: each required key with its default. Many blocks have no required keys, and a schema has no realistic values.

## Consequences

- **Positive:**
  - A block or a list item is one completion, with realistic values to replace.
- **Negative:**
  - An example's values are an example's: they must be replaced, and the validation flags those that the platform would refuse.
  - A block that the example leaves empty or out has no snippet.

## Related ADRs

- [ADR-003: The Platform's Contract Is the Source](003-contract.md)
- [ADR-004: Schemas from the Platform, Bundled as the Fallback](004-schema-source.md)
- [ADR-006: Read YAML as the Platform Does](006-yaml-parity.md)
