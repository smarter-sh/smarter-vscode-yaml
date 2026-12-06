import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CliPrompt } from "../core/api";
import { logText, replyText, sessionKeyOf, transcript } from "../core/chat";

/** A prompt response, with a body as the cli api decodes it, or as the journal keeps it. */
function promptWith(body: unknown, sessionKey = "abc"): CliPrompt {
  return {
    request: { messages: [], session_key: sessionKey },
    response: {
      api: "smarter.sh/v1",
      data: { body, isBase64Encoded: false, statusCode: 200 },
      metadata: { command: "prompt", thing: "LLMClient" },
    },
  } as unknown as CliPrompt;
}

const BODY = {
  choices: [{ index: 0, message: { role: "assistant", content: "first" } }],
  smarter: {
    messages: [
      { role: "smarter", content: "Tool call: calculator" },
      { role: "assistant", content: null, tool_calls: [{ id: "1" }] },
      { role: "tool", content: "7006652" },
      { role: "assistant", content: "`1234 * 5678` = **7,006,652**" },
      { role: "smarter", content: "done" },
    ],
    plugins: [],
    tools: [],
  },
};

describe("replyText", () => {
  it("reads the last assistant message, after the tool calls", () => {
    assert.equal(replyText(promptWith(BODY)), "`1234 * 5678` = **7,006,652**");
  });

  it("reads a body that is still a JSON string, as the journal keeps it", () => {
    assert.equal(
      replyText(promptWith(JSON.stringify(BODY))),
      "`1234 * 5678` = **7,006,652**",
    );
  });

  it("falls back to the first choice, and joins text parts", () => {
    assert.equal(
      replyText(
        promptWith({
          choices: [
            {
              message: {
                role: "assistant",
                content: [
                  { type: "text", text: "a" },
                  { type: "image_url", image_url: {} },
                  { type: "text", text: "b" },
                ],
              },
            },
          ],
          smarter: { messages: [] },
        }),
      ),
      "a\nb",
    );
  });

  it("has no reply for a broken body", () => {
    assert.equal(replyText(promptWith("not json")), undefined);
  });
});

describe("sessionKeyOf", () => {
  it("reads the session to continue", () => {
    assert.equal(sessionKeyOf(promptWith(BODY, "s-1")), "s-1");
    assert.equal(sessionKeyOf(promptWith(BODY, "")), undefined);
  });
});

describe("logText", () => {
  it("reads data.logs, as a string or lines", () => {
    assert.equal(logText({ data: { logs: "a\nb" } }), "a\nb");
    assert.equal(logText({ data: { logs: ["a", "b"] } }), "a\nb");
  });

  it("has no logs for a message-only response", () => {
    assert.equal(logText({ message: "retrieved logs" }), undefined);
    assert.equal(logText({ data: { logs: "  " } }), undefined);
  });
});

describe("transcript", () => {
  it("writes each turn under a heading", () => {
    assert.equal(
      transcript("support", "ubc.smarter.sh", [
        { prompt: "hi", reply: "hello" },
      ]),
      "# Chat with support\n\nOn ubc.smarter.sh.\n\n## You\n\nhi\n\n## support\n\nhello\n",
    );
  });
});
