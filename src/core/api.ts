/**
 * A client of the Smarter cli api (`/api/v1/cli/`), typed by the platform's OpenAPI document
 * (contract/openapi.json, from which src/contract/openapi.d.ts is generated). Every cli operation
 * is a POST, and every response is the journal's envelope: `data` on success, `error` otherwise.
 */
import type { components, operations } from "../contract/openapi";

type Schemas = components["schemas"];

/** The JSON body of an operation's 200 response. */
type Ok<Op extends keyof operations> = operations[Op]["responses"] extends {
  200: { content: { "application/json": infer Body } };
}
  ? Body
  : never;

export type SamKind = Schemas["SAMKind"];
export type CliValidation = Schemas["CliApiValidation"];
export type CliValidationError = Schemas["CliApiValidationError"];
export type CliResource = Schemas["CliApiResource"];
export type CliWhoami = Schemas["CliApiWhoami"];
export type CliGet = Schemas["CliApiGet"];
export type CliApplied = Schemas["CliApiApplied"];
export type CliVersion = Schemas["CliApiVersion"];
export type JournalError = Schemas["SAMJournalApiErrorBody"];
export type CliStatus = Schemas["CliApiStatus"];
export type CliPrompt = Schemas["CliApiPrompt"];
export type JournalPage = Schemas["SAMJournalApiPage"];
export type JournalEntry = Schemas["SAMJournalApiEntry"];
export type AppProject = Schemas["AppBuilderApiProject"];
export type AppProjectDetail = Schemas["AppBuilderApiProjectDetail"];
export type AppApplyResult = Schemas["AppApplyResult"];
export type AppEvent = Schemas["AppEvent"];

/** Applying an app's manifests, or creating its repository, takes longer than other requests. */
const SLOW_REQUEST_MILLISECONDS = 120000;

/** An error of a cli api request: the platform's journaled error, or a network failure. */
export class SmarterApiError extends Error {
  constructor(
    message: string,
    /** The HTTP status, or 0 when the platform couldn't be reached. */
    readonly status: number,
    /** The platform's error, when it returned one. */
    readonly error?: JournalError,
  ) {
    super(message);
    this.name = "SmarterApiError";
  }

  /** Whether the request failed for want of a valid api key. */
  get isUnauthorized(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

export type SmarterApiOptions = {
  /** The platform's url, e.g. https://ubc.smarter.sh. */
  rootUrl: string;
  /** The api key, without the "Token " prefix. */
  apiKey?: string;
  /** Request timeout, in milliseconds. */
  timeout?: number;
  /** The User-Agent header's value. */
  userAgent?: string;
  /** The fetch implementation, for tests. */
  fetch?: typeof fetch;
};

export class SmarterApi {
  readonly rootUrl: string;
  private readonly apiKey?: string;
  private readonly timeout: number;
  private readonly userAgent?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: SmarterApiOptions) {
    this.rootUrl = options.rootUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.timeout = options.timeout ?? 10000;
    this.userAgent = options.userAgent;
    this.fetchImpl = options.fetch ?? fetch;
  }

  /** The url of a cli command, e.g. cliUrl("describe", "Secret", {name: "x"}). */
  cliUrl(
    command: string,
    kind?: string,
    query?: Record<string, string>,
  ): string {
    const path = kind
      ? `${command}/${encodeURIComponent(kind)}/`
      : `${command}/`;
    const search =
      query && Object.keys(query).length
        ? `?${new URLSearchParams(query)}`
        : "";
    return `${this.rootUrl}/api/v1/cli/${path}${search}`;
  }

  /** The url of a REST resource of the api, e.g. restUrl("journal/", {page: "1"}). */
  restUrl(path: string, query?: Record<string, string>): string {
    const search =
      query && Object.keys(query).length
        ? `?${new URLSearchParams(query)}`
        : "";
    return `${this.rootUrl}/api/v1/${path}${search}`;
  }

  /**
   * POST to a cli url. A string body is a YAML manifest, which the platform reads with PyYAML, as it
   * does the smarter cli's; anything else is sent as JSON.
   */
  private post<T>(url: string, body?: unknown): Promise<T> {
    return this.request<T>("POST", url, body);
  }

  private async request<T>(
    method: "GET" | "POST",
    url: string,
    body?: unknown,
    timeout = this.timeout,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined)
      headers["Content-Type"] =
        typeof body === "string" ? "application/x-yaml" : "application/json";
    if (this.apiKey) headers.Authorization = `Token ${this.apiKey}`;
    if (this.userAgent) headers["User-Agent"] = this.userAgent;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        body:
          body === undefined
            ? undefined
            : typeof body === "string"
              ? body
              : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.name === "TimeoutError"
            ? "timed out"
            : error.message
          : String(error);
      throw new SmarterApiError(
        `Could not reach ${this.rootUrl}: ${reason}`,
        0,
      );
    }
    const payload = (await response.json().catch(() => undefined)) as
      | { error?: JournalError | string; detail?: string }
      | undefined;
    if (!response.ok) {
      const error = payload?.error;
      const message =
        typeof error === "string"
          ? error
          : (error?.description ??
            payload?.detail ??
            `${response.status} ${response.statusText}`);
      throw new SmarterApiError(
        message,
        response.status,
        typeof error === "object" ? error : undefined,
      );
    }
    if (payload === undefined)
      throw new SmarterApiError(`${url} did not return JSON.`, response.status);
    return payload as T;
  }

  /** A kind's JSON Schema. Public. */
  async jsonSchema(kind: string): Promise<Schemas["JsonSchema"]> {
    return (
      await this.post<Ok<"json_schema">>(this.cliUrl("json-schema", kind))
    ).data;
  }

  /** An example manifest of a kind. Public. */
  async exampleManifest(kind: string): Promise<Schemas["SAMManifest"]> {
    return (
      await this.post<Ok<"example_manifest">>(
        this.cliUrl("example-manifest", kind),
      )
    ).data;
  }

  /** Validate a manifest, as YAML text or as JSON, against its kind's Pydantic model, without saving it. */
  async validate(manifest: unknown): Promise<CliValidation> {
    return (await this.post<Ok<"validate">>(this.cliUrl("validate"), manifest))
      .data;
  }

  /** Create or update the resource that a manifest, as YAML text or as JSON, declares. */
  async apply(manifest: unknown): Promise<Ok<"apply">> {
    return this.post<Ok<"apply">>(this.cliUrl("apply"), manifest);
  }

  /** A resource's manifest. */
  async describe(kind: string, name: string): Promise<Schemas["SAMManifest"]> {
    return (
      await this.post<Ok<"describe">>(this.cliUrl("describe", kind, { name }))
    ).data;
  }

  /** The resources of a kind. */
  async get(kind: string): Promise<CliGet> {
    return (await this.post<Ok<"get">>(this.cliUrl("get", kind))).data;
  }

  async deploy(kind: string, name: string): Promise<Ok<"deploy">> {
    return this.post<Ok<"deploy">>(this.cliUrl("deploy", kind, { name }));
  }

  async undeploy(kind: string, name: string): Promise<Ok<"undeploy">> {
    return this.post<Ok<"undeploy">>(this.cliUrl("undeploy", kind, { name }));
  }

  async delete(kind: string, name: string): Promise<Ok<"delete">> {
    return this.post<Ok<"delete">>(this.cliUrl("delete", kind, { name }));
  }

  /** The kinds that the platform manages. */
  async resources(): Promise<CliResource[]> {
    return (await this.post<Ok<"resources">>(this.cliUrl("resources"))).data;
  }

  /** The api key's user and account. */
  async whoami(): Promise<CliWhoami> {
    return (await this.post<Ok<"whoami">>(this.cliUrl("whoami"))).data;
  }

  /**
   * A resource's logs. The contract types the response as a message only, but kinds that have logs,
   * e.g. an LLMHost, return them as data.logs: see {@link logText}.
   */
  async logs(kind: string, name: string): Promise<Ok<"logs">> {
    return this.post<Ok<"logs">>(this.cliUrl("logs", kind, { name }));
  }

  /** The platform's infrastructure and compute. */
  async status(): Promise<CliStatus> {
    return (await this.post<Ok<"status">>(this.cliUrl("status"))).data;
  }

  /**
   * Send a message to an LLMClient, and return its request and chat completion. The platform keeps
   * the chat session under the uid, so the next prompt continues it unless `newSession` is set.
   */
  async prompt(
    llmclient: string,
    prompt: string,
    options: { uid: string; newSession?: boolean; sessionKey?: string },
  ): Promise<CliPrompt> {
    const query: Record<string, string> = { uid: options.uid };
    if (options.newSession) query.new_session = "true";
    const url = `${this.rootUrl}/api/v1/cli/prompt/${encodeURIComponent(llmclient)}/?${new URLSearchParams(query)}`;
    // null is the platform's default for both: the session's own messages, and the uid's session.
    const body: Schemas["CliApiPromptBody"] = {
      prompt,
      messages: null,
      session_key: options.sessionKey ?? null,
    };
    return (await this.post<Ok<"prompt">>(url, body)).data;
  }

  /** A page of the journal of the api key's account: its api requests, newest first. */
  async journal(
    options: { page?: number; pageSize?: number; search?: string } = {},
  ): Promise<JournalPage> {
    const query: Record<string, string> = {};
    if (options.page) query.page = String(options.page);
    if (options.pageSize) query.page_size = String(options.pageSize);
    if (options.search) query.search = options.search;
    return this.request<Ok<"journal_list">>(
      "GET",
      this.restUrl("journal/", query),
    );
  }

  /** A journal entry, with its request and response. */
  async journalEntry(key: string): Promise<JournalEntry> {
    return this.request<Ok<"journal_retrieve">>(
      "GET",
      this.restUrl(`journal/${encodeURIComponent(key)}/`),
    );
  }

  /** The url of App Builder's api, for one project or for all of them. */
  private appUrl(
    id?: string,
    route = "",
    query?: Record<string, string>,
  ): string {
    const project = id ? `${encodeURIComponent(id)}/${route}` : "";
    return this.restUrl(`app-builder/${project}`, query);
  }

  /** The api key's user's App Builder projects, the one that they worked on last first. */
  async appProjects(): Promise<AppProject[]> {
    return this.request<Ok<"appbuilder_project_list">>("GET", this.appUrl());
  }

  async createAppProject(name: string): Promise<AppProject> {
    const body: Schemas["AppProjectNameRequest"] = { name };
    return this.request<AppProject>(
      "POST",
      this.appUrl(),
      body,
      Math.max(this.timeout, SLOW_REQUEST_MILLISECONDS),
    );
  }

  async renameAppProject(id: string, name: string): Promise<AppProject> {
    const body: Schemas["AppProjectNameRequest"] = { name };
    return this.post<Ok<"appbuilder_project_rename">>(
      this.appUrl(id, "rename/"),
      body,
    );
  }

  /** A project, with its chat, files, Secrets, folder and team. */
  async appProject(id: string): Promise<AppProjectDetail> {
    return this.request<Ok<"appbuilder_project_retrieve">>(
      "GET",
      this.appUrl(id),
    );
  }

  /** The text of one of a project's files. */
  async appFile(id: string, path: string): Promise<string> {
    const file = await this.request<Ok<"appbuilder_project_file">>(
      "GET",
      this.appUrl(id, "file/", { path }),
    );
    return file.content;
  }

  /** Save the value of a Secret that the app requires. */
  async saveAppSecret(id: string, name: string, secret: string): Promise<void> {
    const body: Schemas["AppSecretRequest"] = { name, secret };
    await this.post<unknown>(this.appUrl(id, "secrets/"), body);
  }

  /** Apply some of a project's manifests, by path. */
  async applyApp(id: string, manifests: string[]): Promise<AppApplyResult> {
    const body: Schemas["AppApplyRequest"] = { manifests };
    return this.request<Ok<"appbuilder_project_apply">>(
      "POST",
      this.appUrl(id, "apply/"),
      body,
      Math.max(this.timeout, SLOW_REQUEST_MILLISECONDS),
    );
  }

  /** Stop App Builder's team. */
  async cancelAppTeam(id: string): Promise<void> {
    await this.post<unknown>(this.appUrl(id, "team/cancel/"));
  }

  /**
   * Send a request whose response is a stream, and return the response as it is. It has no timeout: the
   * caller ends it with the signal. The key is never sent on to another host, because a redirect fails.
   */
  async stream(
    path: string,
    init: {
      method: "GET" | "POST";
      headers?: Record<string, string>;
      body?: Uint8Array;
      signal: AbortSignal;
    },
  ): Promise<Response> {
    const headers: Record<string, string> = { ...init.headers };
    if (this.apiKey) headers.Authorization = `Token ${this.apiKey}`;
    if (this.userAgent) headers["User-Agent"] = this.userAgent;
    return this.fetchImpl(`${this.rootUrl}${path}`, {
      method: init.method,
      headers,
      body: init.body as RequestInit["body"],
      redirect: "error",
      signal: init.signal,
    });
  }

  /** Follow a project's events, until the signal ends it. */
  appEvents(id: string, signal: AbortSignal): Promise<Response> {
    const path = this.appUrl(id, "events/").slice(this.rootUrl.length);
    return this.stream(path, {
      method: "GET",
      headers: { Accept: "text/event-stream" },
      signal,
    });
  }

  /** The platform's version. */
  async version(): Promise<CliVersion> {
    return (await this.post<Ok<"version">>(this.cliUrl("version"))).data;
  }
}
