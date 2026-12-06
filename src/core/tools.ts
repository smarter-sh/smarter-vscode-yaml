/**
 * The text results of the extension's language model tools: what an AI assistant reads after it
 * validates a manifest, looks up a kind, or reads the platform's resources. Plain text, short, and
 * with line numbers where they help the assistant fix a manifest.
 */
import type { CliValidation } from "./api";
import type { ResourceRow } from "./resources";
import type { Problem } from "./validate";

/** A 1-based line and column of an offset of a text. */
export function lineColumn(
  text: string,
  offset: number,
): { line: number; column: number } {
  const before = text.slice(0, offset);
  const line = before.split("\n").length;
  const column = offset - (before.lastIndexOf("\n") + 1) + 1;
  return { line, column };
}

/** The problems that the schema validation found, one per line, with where they are. */
export function problemsReport(text: string, problems: Problem[]): string {
  if (!problems.length)
    return "The manifest is valid against its kind's JSON Schema: no problems.";
  const sorted = [...problems].sort((a, b) => a.span.start - b.span.start);
  const lines = sorted.map((p) => {
    const { line, column } = lineColumn(text, p.span.start);
    return `- line ${line}, column ${column}: ${p.severity}: ${p.message} [${p.code}]`;
  });
  const errors = problems.filter((p) => p.severity === "error").length;
  return [
    `The manifest has ${errors} error(s) and ${problems.length - errors} other problem(s), from its kind's JSON Schema:`,
    ...lines,
  ].join("\n");
}

/** The platform's own validation, as `apply` would run it. */
export function platformReport(
  host: string,
  validation: CliValidation,
): string {
  if (validation.valid && !validation.errors.length)
    return `${host} validated the manifest, as apply would: it is valid.`;
  return [
    `${host} validated the manifest, as apply would, and found ${validation.errors.length} error(s):`,
    ...validation.errors.map((e) => {
      const where = e.loc?.length ? `${e.loc.join(".")}: ` : "";
      return `- ${where}${e.message}${e.type ? ` [${e.type}]` : ""}`;
    }),
  ].join("\n");
}

/** The kinds, each with its description, one per line. */
export function kindsReport(
  kinds: Array<{ kind: string; description?: string }>,
): string {
  return [
    `Smarter manifests (apiVersion: smarter.sh/v1) have ${kinds.length} kinds:`,
    ...kinds.map(
      (k) => `- ${k.kind}${k.description ? `: ${k.description}` : ""}`,
    ),
  ].join("\n");
}

/** A kind's description, documentation, example manifest and, if asked for, its JSON Schema. */
export function kindReport(options: {
  kind: string;
  description?: string;
  docsUrl: string;
  exampleYaml?: string;
  schema?: unknown;
}): string {
  const parts = [
    `# ${options.kind}`,
    options.description ?? "",
    `Documentation: ${options.docsUrl}`,
  ];
  if (options.exampleYaml)
    parts.push(
      "An example manifest:",
      "```yaml\n" + options.exampleYaml.trimEnd() + "\n```",
    );
  if (options.schema !== undefined)
    parts.push(
      "Its JSON Schema:",
      "```json\n" + JSON.stringify(options.schema) + "\n```",
    );
  return parts.filter(Boolean).join("\n\n");
}

/** A kind's resources on the platform, one per line. */
export function resourcesReport(
  kind: string,
  host: string,
  rows: ResourceRow[],
  unnamed: number,
): string {
  if (!rows.length && !unnamed) return `${host} has no ${kind} resources.`;
  return [
    `${host} has ${rows.length} ${kind} resource(s)${unnamed ? `, and ${unnamed} without a name` : ""}:`,
    ...rows.map((r) => {
      const notes = [
        r.deployed === undefined
          ? ""
          : r.deployed
            ? "deployed"
            : "not deployed",
        r.description ?? "",
      ].filter(Boolean);
      return `- ${r.name}${notes.length ? `: ${notes.join(", ")}` : ""}`;
    }),
  ].join("\n");
}
