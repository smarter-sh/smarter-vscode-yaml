import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  indexText,
  kindsLabel,
  manifestReferences,
  ReferenceField,
  referenceFields,
  ReferenceIndex,
} from "../core/references";
import { parseManifests } from "../core/yamlDoc";
import { KINDS, schemaOf } from "./helpers";

const fieldsOf = (kind: string) => referenceFields(kind, schemaOf(kind), KINDS);

const fieldsFor = (kind: string): ReferenceField[] | undefined =>
  KINDS.includes(kind) ? fieldsOf(kind) : undefined;

describe("referenceFields", () => {
  it("finds the references of every kind in the bundled schemas", () => {
    const all = KINDS.flatMap((kind) =>
      fieldsOf(kind).map(
        (f) => `${kind}.${f.path.join(".")} -> ${f.kinds.join("|")}`,
      ),
    ).sort();
    const plugins = KINDS.filter((k) => k.endsWith("Plugin")).join("|");
    assert.deepEqual(all, [
      "ApiConnection.spec.connection.apiKey -> Secret",
      "ApiConnection.spec.connection.proxyPassword -> Secret",
      "ApiPlugin.spec.connection -> ApiConnection",
      "ApiPlugin.spec.prompt.provider -> Provider",
      "Catalog.spec.source.mcpClient -> MCPClient",
      `Catalog.spec.source.plugin -> ${plugins}`,
      "FileLibraryPlugin.spec.fileLibraryData.source.dropbox.clientSecret -> Secret",
      "FileLibraryPlugin.spec.fileLibraryData.source.googleDrive.serviceAccountKey -> Secret",
      "FileLibraryPlugin.spec.fileLibraryData.source.oneDrive.clientSecret -> Secret",
      "FileLibraryPlugin.spec.fileLibraryData.source.s3.cloudfront.privateKey -> Secret",
      "FileLibraryPlugin.spec.prompt.provider -> Provider",
      "Guardrail.spec.config.provider -> Provider",
      "ImageSearchPlugin.spec.imageSearchData.apiKey -> Secret",
      "ImageSearchPlugin.spec.prompt.provider -> Provider",
      "Interview.spec.order.catalog -> Catalog",
      "LLMClient.spec.config.authentication.secret -> Secret",
      "LLMClient.spec.config.interview -> Interview",
      "LLMClient.spec.config.prompt.provider -> Provider",
      "LLMClient.spec.guardrails -> Guardrail",
      "LLMClient.spec.mcpClients -> MCPClient",
      `LLMClient.spec.plugins -> ${plugins}`,
      "LLMClient.spec.vectorsearches -> Vectorsearch",
      "LLMHost.spec.model.tokenSecret -> Secret",
      "LLMHost.spec.network.apiKeySecret -> Secret",
      "MCPClient.spec.config.credentials -> Secret",
      "MCPClient.spec.config.oauth.clientSecret -> Secret",
      "Orchestrator.spec.config.harnesses.*.llmClientName -> LLMClient",
      "Plugin.spec.prompt.provider -> Provider",
      "Prompt.spec.llmclient -> LLMClient",
      "Provider.spec.provider.api_key -> Secret",
      "Proxy.spec.apiKey -> Secret",
      "Proxy.spec.customDomain -> CustomDomain",
      "Proxy.spec.guardrails -> Guardrail",
      "Proxy.spec.provider -> Provider",
      "SkillPlugin.spec.prompt.provider -> Provider",
      "SqlConnection.spec.connection.password -> Secret",
      "SqlConnection.spec.connection.proxyPassword -> Secret",
      "SqlPlugin.spec.connection -> SqlConnection",
      "SqlPlugin.spec.prompt.provider -> Provider",
      "StaticPlugin.spec.prompt.provider -> Provider",
      "User.spec.config.passwordSecret -> Secret",
      "Vectorsearch.spec.config.auth_secret_name -> Secret",
      "Vectorsearch.spec.config.vectorstore_name -> Vectorstore",
      "Vectorstore.spec.connection -> ApiConnection",
      "Vectorstore.spec.embeddings.provider -> Provider",
      "WebsearchPlugin.spec.prompt.provider -> Provider",
      "WebsearchPlugin.spec.websearchData.search.apiKey -> Secret",
    ]);
  });

  it("follows the platform's wording, not a hand-made list", () => {
    const schema = {
      type: "object",
      properties: {
        spec: {
          type: "object",
          properties: {
            vault: { description: "the name of the Smarter Secret to use" },
            owner: { description: "The first name of the User." },
            self: { description: "the name of a Budget" },
            items: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  host: { description: "names of one or more LLMHosts" },
                },
              },
            },
          },
        },
      },
    };
    assert.deepEqual(referenceFields("Budget", schema, KINDS), [
      { path: ["spec", "vault"], kinds: ["Secret"] },
      { path: ["spec", "items", "*", "host"], kinds: ["LLMHost"] },
    ]);
  });
});

const CLIENT = `apiVersion: smarter.sh/v1
kind: LLMClient
metadata:
  name: support
  description: d
  version: 1.0.0
spec:
  guardrails: [pii, "injection"]
  plugins:
    - weather
  mcpClients: []
`;

const PLUGIN = `apiVersion: smarter.sh/v1
kind: ApiPlugin
metadata:
  name: 'weather'
spec:
  connection: weather_api
---
apiVersion: smarter.sh/v1
kind: Guardrail
metadata:
  name: pii
`;

describe("manifestReferences", () => {
  it("finds single names and lists of names, without their quotes", () => {
    const manifest = parseManifests(CLIENT)[0];
    const refs = manifestReferences(manifest, fieldsOf("LLMClient"));
    assert.deepEqual(
      refs.map((r) => [
        r.name,
        r.kinds.length > 1 ? "plugins" : r.kinds[0],
        CLIENT.slice(r.span.start, r.span.end),
        r.path.join("."),
      ]),
      [
        ["pii", "Guardrail", "pii", "spec.guardrails.0"],
        ["injection", "Guardrail", "injection", "spec.guardrails.1"],
        ["weather", "plugins", "weather", "spec.plugins.0"],
      ],
    );
  });
});

describe("ReferenceIndex", () => {
  const index = new ReferenceIndex();
  index.set("file:///client.yaml", indexText(CLIENT, fieldsFor));
  index.set("file:///plugin.yaml", indexText(PLUGIN, fieldsFor));
  index.set("file:///other.yaml", indexText("a: 1\n", fieldsFor));

  it("finds a resource's definitions, across kinds", () => {
    const found = index.definitions(["ApiPlugin", "SqlPlugin"], "weather");
    assert.equal(found.length, 1);
    assert.equal(found[0].uri, "file:///plugin.yaml");
    assert.equal(
      PLUGIN.slice(found[0].item.span.start, found[0].item.span.end),
      "weather",
    );
  });

  it("finds the references to a resource", () => {
    const found = index.references("Guardrail", "pii");
    assert.deepEqual(
      found.map((f) => [f.uri, f.item.path.join(".")]),
      [["file:///client.yaml", "spec.guardrails.0"]],
    );
    assert.equal(index.references("ApiPlugin", "weather").length, 1);
  });

  it("says what is at an offset", () => {
    const at = index.at("file:///client.yaml", CLIENT.indexOf("injection") + 2);
    assert.equal(at?.type, "reference");
    assert.equal(at?.item.name, "injection");
    const def = index.at("file:///plugin.yaml", PLUGIN.indexOf("pii"));
    assert.equal(def?.type, "definition");
    assert.equal(index.at("file:///client.yaml", 0), undefined);
  });

  it("forgets files without manifests", () => {
    assert.equal(index.get("file:///other.yaml"), undefined);
  });
});

describe("kindsLabel", () => {
  it("names one kind, or a list of them", () => {
    assert.equal(kindsLabel(["Secret"]), "Secret");
    assert.equal(kindsLabel(["A", "B", "C"]), "A, B or C");
  });
});
