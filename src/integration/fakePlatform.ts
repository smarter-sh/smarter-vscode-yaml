/** A stand-in for a Smarter platform, with one App Builder project, for the integration tests. */
import { createServer, IncomingMessage, Server, ServerResponse } from "http";
import type { AddressInfo } from "net";

import type { AppProjectDetail } from "../core/api";

export const PROJECT_ID = "rMTAwx";
export const SESSION_KEY = "a".repeat(64);
const API_PATH = "/api/v1/llm-clients/rMTIzx/";

export type Received = { route: string; authorization?: string; body: string };

export function projectDetail(): AppProjectDetail {
  return {
    project: {
      id: PROJECT_ID,
      name: "Clinic",
      description: "Answers the clinic's questions.",
      status: "new",
      createdAt: "2026-12-24T12:00:00Z",
      updatedAt: "2026-12-24T12:00:00Z",
      workedOnAt: "2026-12-24T12:00:00Z",
      consolePath: `/app-builder/${PROJECT_ID}/`,
    },
    chat: {
      apiPath: API_PATH,
      sessionKey: SESSION_KEY,
      historyKey: 0,
      isReporting: false,
    },
    designPath: "docs/Design.md",
    files: [{ id: 1, path: "docs/Design.md", state: null }],
    manifests: [],
    secrets: [],
    folder: { isConnected: false, name: "", computer: "", conflicts: [] },
    team: null,
  };
}

export class FakePlatform {
  readonly received: Received[] = [];
  private readonly server: Server;
  private readonly streams = new Set<ServerResponse>();

  constructor() {
    this.server = createServer((request, response) => {
      void this.answer(request, response);
    });
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) =>
      this.server.listen(0, "127.0.0.1", resolve),
    );
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): void {
    this.server.close();
    this.server.closeAllConnections();
  }

  /** The requests to a route so far. */
  requests(route: string): Received[] {
    return this.received.filter((request) => request.route === route);
  }

  /** Send an event of the project to every open stream. */
  send(event: object): void {
    for (const stream of this.streams)
      stream.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  private async answer(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    let body = "";
    for await (const chunk of request) body += String(chunk);
    const url = new URL(request.url ?? "/", "http://localhost");
    const route = `${request.method} ${url.pathname}`;
    const { authorization } = request.headers;
    this.received.push({ route, authorization, body });
    const json = (value: unknown, status = 200) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(value));
    };
    const project = `/api/v1/app-builder/${PROJECT_ID}/`;
    switch (route) {
      case "GET /api/v1/app-builder/":
        return json([projectDetail().project]);
      case "POST /api/v1/app-builder/":
        return json(projectDetail().project, 201);
      case `GET ${project}`:
        return json(projectDetail());
      case `GET ${project}events/`:
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.write("retry: 3000\n\nevent: ready\ndata: {}\n\n");
        this.streams.add(response);
        response.on("close", () => this.streams.delete(response));
        return;
      default:
        return json({ detail: "Not found." }, 404);
    }
  }
}
