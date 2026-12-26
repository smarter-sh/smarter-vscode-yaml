/**
 * The open project, kept up to date: the platform streams what happens to it, and each event has the
 * extension read the project again. Without a stream, it is read every few seconds.
 */
import * as vscode from "vscode";

import type { AppEvent, AppProjectDetail, SmarterApi } from "../core/api";
import { SmarterApiError } from "../core/api";
import { parseAppEvent, serverSentEvents } from "../core/appBuilder/events";
import { log } from "../log";

/** How long to wait for more events before the project is read, so that several cause one request. */
const GATHER_MILLISECONDS = 250;

/** How often the project is read while its events arrive, and while they don't. */
const LIVE_REFRESH_MILLISECONDS = 30000;
const REFRESH_MILLISECONDS = 5000;

/** How soon a stream that ended, or that the platform refused, is opened again. */
const RECONNECT_MILLISECONDS = 3000;
const REFUSED_MILLISECONDS = 30000;

export class LiveProject implements vscode.Disposable {
  private readonly onDidChangeEmitter = new vscode.EventEmitter<void>();
  /** Fires when the project was read, or when one of App Builder's team does something. */
  readonly onDidChange = this.onDidChangeEmitter.event;
  detail?: AppProjectDetail;
  activity: Pick<AppEvent, "member" | "activity"> | null = null;
  private readonly ending = new AbortController();
  private stream?: AbortController;
  private isLive = false;
  private refreshTimer?: NodeJS.Timeout;
  private reading?: Promise<void>;
  private isOutdated = false;

  constructor(
    readonly id: string,
    readonly api: SmarterApi,
  ) {}

  /** Read the project. An error of the first time is thrown: later, what was read last stays. */
  async load(): Promise<void> {
    this.detail = await this.api.appProject(this.id);
  }

  /** Read the project again now, or once more after the reading that is under way. */
  async refresh(): Promise<void> {
    if (this.reading) {
      this.isOutdated = true;
      return this.reading;
    }
    this.reading = this.read();
    try {
      await this.reading;
    } finally {
      this.reading = undefined;
      this.schedule();
    }
  }

  private async read(): Promise<void> {
    do {
      this.isOutdated = false;
      try {
        const detail = await this.api.appProject(this.id);
        if (this.ending.signal.aborted) return;
        this.detail = detail;
        this.onDidChangeEmitter.fire();
      } catch (error) {
        log.warn(`Reading the App Builder project failed: ${String(error)}`);
        return;
      }
    } while (this.isOutdated && !this.ending.signal.aborted);
  }

  /** Read the project after a while: soon after an event, and now and then without one. */
  private schedule(delay?: number): void {
    clearTimeout(this.refreshTimer);
    // a sidebar that nobody sees gives its connection back, and reads nothing.
    if (this.ending.signal.aborted || !this.stream) return;
    const usual = this.isLive
      ? LIVE_REFRESH_MILLISECONDS
      : REFRESH_MILLISECONDS;
    this.refreshTimer = setTimeout(() => void this.refresh(), delay ?? usual);
  }

  /** Read the project after an event. One that is being read now may already be out of date. */
  private readSoon(): void {
    if (this.reading) this.isOutdated = true;
    else this.schedule(GATHER_MILLISECONDS);
  }

  /** Follow the project while the sidebar is visible. */
  setVisible(isVisible: boolean): void {
    if (isVisible === !!this.stream || this.ending.signal.aborted) return;
    if (!isVisible) {
      this.stream?.abort();
      this.stream = undefined;
      this.isLive = false;
      clearTimeout(this.refreshTimer);
      return;
    }
    const stream = new AbortController();
    this.stream = stream;
    void this.follow(stream.signal);
    this.schedule();
  }

  private async follow(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      let delay = RECONNECT_MILLISECONDS;
      try {
        const response = await this.api.appEvents(this.id, signal);
        if (!response.ok || !response.body)
          throw new SmarterApiError(`HTTP ${response.status}`, response.status);
        for await (const { event, data } of serverSentEvents(response.body)) {
          if (signal.aborted) return;
          this.receive(event, data);
        }
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof SmarterApiError) delay = REFUSED_MILLISECONDS;
        log.debug(`App Builder's events stopped: ${String(error)}`);
      }
      this.isLive = false;
      this.schedule();
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  private receive(event: string, data: string): void {
    if (event === "ready") {
      this.isLive = true;
      // what happened while there was no stream.
      this.readSoon();
      return;
    }
    const happened = parseAppEvent(data);
    if (!happened) return;
    if (happened.kind === "activity") {
      this.activity = {
        member: happened.member,
        activity: happened.activity,
      };
      this.onDidChangeEmitter.fire();
      return;
    }
    this.readSoon();
  }

  dispose(): void {
    this.ending.abort();
    this.stream?.abort();
    clearTimeout(this.refreshTimer);
    this.onDidChangeEmitter.dispose();
  }
}
