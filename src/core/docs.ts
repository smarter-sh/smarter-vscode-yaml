/**
 * Links to each kind's documentation on docs.smarter.sh.
 *
 * A kind's JSON Schema has the link, as its `externalDocs`, which the platform takes from smarter-types. The pages
 * below are for a schema without one: a platform older than that, or no schema at all.
 */
import { isRecord } from "./yamlDoc";
import type { JsonSchema } from "./schema";

export const DOCS_ROOT = "https://docs.smarter.sh";

/** The docs.smarter.sh page of each kind that has one, under smarter-resources/. */
const PAGES: Record<string, string> = {
  account: "smarter-account",
  apiconnection: "smarter-connection",
  apiplugin: "llmtool/plugin/api",
  authtoken: "smarter-authtoken",
  budget: "smarter-budget",
  catalog: "smarter-catalog",
  customdomain: "smarter-custom-domain",
  database: "smarter-database",
  filelibraryplugin: "llmtool/plugin/file-library",
  filestore: "smarter-file-store",
  guardrail: "smarter-guardrail",
  imagesearchplugin: "llmtool/plugin/image-search",
  interview: "smarter-interview",
  llmclient: "smarter-llmclient",
  llmhost: "smarter-llmhost",
  llmhostcompute: "smarter-llmhost",
  mcpclient: "smarter-mcpclient",
  orchestrator: "smarter-orchestrator",
  plugin: "llmtool/plugin/static",
  prompt: "smarter-prompt",
  provider: "smarter-provider",
  proxy: "smarter-proxy",
  secret: "smarter-secret",
  skillplugin: "llmtool/plugin/skill",
  smarterauthtoken: "smarter-authtoken",
  sqlconnection: "smarter-connection",
  sqlplugin: "llmtool/plugin/sql",
  staticplugin: "llmtool/plugin/static",
  user: "smarter-account",
  vectorsearch: "smarter-vectorsearch",
  vectorstore: "smarter-vectorstore",
  websearchplugin: "llmtool/plugin/websearch",
};

/** Return the `externalDocs` link of a schema, if it is a page of docs.smarter.sh. */
function schemaDocsUrl(schema: JsonSchema | undefined): string | undefined {
  const externalDocs = schema?.externalDocs;
  if (!isRecord(externalDocs)) return undefined;
  const url = externalDocs.url;
  // the platform sends the schema, so its link is opened only if it leads to the documentation.
  if (typeof url !== "string" || !url.startsWith(`${DOCS_ROOT}/`))
    return undefined;
  return url;
}

/** Return the url of a kind's documentation, from its schema if that has it, or of a search for it. */
export function docsUrl(kind: string, schema?: JsonSchema): string {
  const fromSchema = schemaDocsUrl(schema);
  if (fromSchema) return fromSchema;
  const page = PAGES[kind.toLowerCase()];
  if (page) return `${DOCS_ROOT}/smarter-resources/${page}.html`;
  return `${DOCS_ROOT}/search.html?q=${encodeURIComponent(kind)}`;
}
