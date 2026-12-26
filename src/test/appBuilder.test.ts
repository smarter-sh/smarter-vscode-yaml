import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  connectArguments,
  connectEnvironment,
  explainExit,
  parseCliEvent,
  projectOfMarker,
  stateAfter,
} from "../core/appBuilder/cli";
import { checkChatRequest } from "../core/appBuilder/chatRequest";
import { parseAppEvent, serverSentEvents } from "../core/appBuilder/events";
import type { ChatRequest } from "../core/appBuilder/protocol";
import { SmarterApi } from "../core/api";

const CHAT = { apiPath: "/api/v1/llm-clients/rMTIzx/", sessionKey: "abc" };

function chatRequest(
  route: string,
  changes: Partial<ChatRequest> = {},
): ChatRequest {
  return {
    url: `https://example.com${CHAT.apiPath}${route}`,
    method: "POST",
    headers: {},
    ...changes,
  };
}

function bytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

describe("checkChatRequest", () => {
  it("passes on the chat's requests, without the page's own credentials", () => {
    const body = bytes({ session_key: "abc", messages: [] });
    const checked = checkChatRequest(
      chatRequest("prompt/?session_key=abc", {
        body,
        headers: {
          Accept: "text/event-stream",
          Authorization: "Token x",
          Cookie: "a=b",
          "X-CSRFToken": "x",
          "X-Smarter-Client": "ui-chat",
        },
      }),
      CHAT,
    );
    assert.equal(checked.path, `${CHAT.apiPath}prompt/?session_key=abc`);
    assert.deepEqual(checked.headers, {
      accept: "text/event-stream",
      "x-smarter-client": "ui-chat",
    });
    assert.equal(checked.body, body);
    const form = new Uint8Array([1, 2, 3]);
    const upload = chatRequest("attachments/?session_key=abc", { body: form });
    assert.equal(checkChatRequest(upload, CHAT).body, form);
  });

  it("refuses everything else", () => {
    const session = "?session_key=abc";
    const refused: Record<string, ChatRequest> = {
      "another method": chatRequest(`config/${session}`, { method: "DELETE" }),
      "another route": chatRequest(`rename/${session}`),
      "another api": chatRequest(`../../cli/apply/${session}`),
      "an encoded path": chatRequest(`%2e%2e/%2e%2e/cli/apply/${session}`),
      "another session": chatRequest("config/?session_key=x"),
      "two sessions": chatRequest(`config/${session}&session_key=x`),
      "no session": chatRequest("config/"),
      "a body for another session": chatRequest(`prompt/${session}`, {
        body: bytes({ session_key: "x" }),
      }),
      "a body that isn't JSON": chatRequest(`prompt/${session}`, {
        body: new Uint8Array([1]),
      }),
      "a body that is a list": chatRequest(`prompt/${session}`, {
        body: bytes([]),
      }),
    };
    for (const [name, request] of Object.entries(refused))
      assert.throws(() => checkChatRequest(request, CHAT), /project/, name);
    assert.throws(() =>
      checkChatRequest(chatRequest("", { url: "config/" }), CHAT),
    );
  });
});

describe("serverSentEvents", () => {
  it("reads events that arrive in pieces", async () => {
    async function* chunks() {
      const text =
        'retry: 3000\n\nevent: ready\ndata: {}\n\n: keepalive\n\ndata: {"kind":\ndata: "é"}\r\n\r\ndata: cut';
      const all = new TextEncoder().encode(text);
      for (let i = 0; i < all.length; i += 3) yield all.slice(i, i + 3);
    }
    const events = [];
    for await (const event of serverSentEvents(chunks())) events.push(event);
    assert.deepEqual(events, [
      { event: "ready", data: "{}" },
      { event: "message", data: '{"kind":\n"é"}' },
    ]);
  });

  it("ignores what isn't an event of a project", () => {
    assert.equal(parseAppEvent('{"kind":"team"}')?.kind, "team");
    for (const text of ["{", "[]", "null", '{"kind":1}'])
      assert.equal(parseAppEvent(text), undefined, text);
  });
});

describe("the smarter cli", () => {
  it("gets the key in its environment, and never as a parameter", () => {
    const parameters = connectArguments("/tmp/app", "rMTAwx", true);
    assert.deepEqual(parameters.slice(0, 5), [
      "app",
      "connect",
      "/tmp/app",
      "--project",
      "rMTAwx",
    ]);
    assert.ok(parameters.includes("--json_lines"));
    assert.ok(parameters.includes("--yes"));
    assert.ok(!connectArguments("/tmp/app", "x", false).includes("--yes"));
    const environment = connectEnvironment(
      { PATH: "/bin", ELECTRON_RUN_AS_NODE: "1" },
      "http://localhost:9357",
      "key",
    );
    assert.deepEqual(environment, {
      PATH: "/bin",
      SMARTER_BASE_URL: "http://localhost:9357",
      SMARTER_API_KEY: "key",
    });
  });

  it("says how the connection is", () => {
    const line = '{"event":"failed","message":"No.","code":"replaced"}';
    assert.deepEqual(parseCliEvent(line), {
      event: "failed",
      message: "No.",
      code: "replaced",
    });
    for (const text of ["", "Welcome!", "1", '{"message":"x"}'])
      assert.equal(parseCliEvent(text), undefined, text);

    let state = stateAfter(
      { state: "connecting", path: "/a" },
      { event: "connected", message: "" },
    );
    assert.deepEqual(state, { state: "connected", path: "/a" });
    assert.equal(stateAfter(state, { event: "activity", message: "x" }), state);
    assert.equal(stateAfter(state, { event: "new", message: "x" }), state);
    state = stateAfter(state, { event: "notice", message: "Look." });
    assert.deepEqual(state, {
      state: "connected",
      path: "/a",
      message: "Look.",
    });
    for (const event of ["connecting", "unreachable", "failed"])
      assert.equal(stateAfter(state, { event, message: "" }).state, event);
    const ended = { event: "disconnected", message: "" };
    assert.deepEqual(stateAfter(state, ended), { state: "none" });
  });

  it("explains why it ended", () => {
    const missing = explainExit("/a", "", { code: "ENOENT", message: "x" });
    assert.ok(missing.needsCli);
    const old = explainExit("/a", "Error: unknown flag: --json_lines\n");
    assert.ok(old.needsCli);
    const denied = explainExit("/a", "", { code: "EACCES", message: "Denied" });
    assert.equal(denied.message, "Denied");
    assert.equal(explainExit("/a", "Hello\n\nError: No.\n").message, "No.");
    assert.match(explainExit("/a", "").message ?? "", /stopped/);
  });

  it("marks the folder of a project", () => {
    assert.equal(projectOfMarker('{"projectId":"rMTAwx"}'), "rMTAwx");
    for (const text of ["{", "{}", '{"projectId":"../x"}'])
      assert.equal(projectOfMarker(text), undefined, text);
  });
});

describe("SmarterApi for App Builder", () => {
  it("sends its requests to the public api", async () => {
    const sent: Array<[string, string, unknown]> = [];
    const api = new SmarterApi({
      rootUrl: "https://example.com",
      apiKey: "k",
      userAgent: "test",
      fetch: ((url: string, init: RequestInit) => {
        sent.push([
          init.method ?? "",
          url.slice("https://example.com/api/v1/app-builder/".length),
          typeof init.body === "string" ? JSON.parse(init.body) : undefined,
        ]);
        assert.equal(
          (init.headers as Record<string, string>).Authorization,
          "Token k",
        );
        return Promise.resolve(Response.json({ content: "text" }));
      }) as typeof fetch,
    });
    await api.appProjects();
    await api.createAppProject("A");
    await api.renameAppProject("x", "B");
    await api.appProject("x");
    assert.equal(await api.appFile("x", "docs/a b.md"), "text");
    await api.saveAppSecret("x", "key", "v");
    await api.applyApp("x", ["a.yaml"]);
    await api.cancelAppTeam("x");
    await api.appEvents("x", new AbortController().signal);
    assert.deepEqual(sent, [
      ["GET", "", undefined],
      ["POST", "", { name: "A" }],
      ["POST", "x/rename/", { name: "B" }],
      ["GET", "x/", undefined],
      ["GET", "x/file/?path=docs%2Fa+b.md", undefined],
      ["POST", "x/secrets/", { name: "key", secret: "v" }],
      ["POST", "x/apply/", { manifests: ["a.yaml"] }],
      ["POST", "x/team/cancel/", undefined],
      ["GET", "x/events/", undefined],
    ]);
  });
});
