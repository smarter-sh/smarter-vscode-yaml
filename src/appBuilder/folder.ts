/**
 * The folder on this computer that belongs to the open project. The smarter cli does all of the work in it:
 * this runs `smarter app connect`, and follows what it says (src/core/appBuilder/cli.ts).
 */
import { ChildProcessWithoutNullStreams, spawn } from "child_process";
import * as os from "os";
import { createInterface } from "readline";
import * as vscode from "vscode";

import {
  connectArguments,
  connectEnvironment,
  explainExit,
  FOLDER_HAS_FILES,
  parseCliEvent,
  stateAfter,
} from "../core/appBuilder/cli";
import type { FolderConnectionState } from "../core/appBuilder/protocol";
import { log } from "../log";
import { settings } from "../settings";

/** How long the cli has to disconnect the folder before it is killed. */
const STOP_MILLISECONDS = 5000;

/** How much of what the cli prints to stderr is kept, to explain why it ended. */
const MAXIMUM_ERROR_LENGTH = 4000;

export type FolderTarget = {
  path: string;
  projectId: string;
  rootUrl: string;
  apiKey: string;
};

const NONE: FolderConnectionState = { state: "none" };

export class FolderConnection implements vscode.Disposable {
  private readonly onDidChangeEmitter = new vscode.EventEmitter<void>();
  /** Fires when the connection's state changes. */
  readonly onDidChange = this.onDidChangeEmitter.event;
  private process?: ChildProcessWithoutNullStreams;
  private current = NONE;

  get state(): FolderConnectionState {
    return this.current;
  }

  private change(state: FolderConnectionState): void {
    this.current = state;
    this.onDidChangeEmitter.fire();
  }

  /** Connect a folder. The person is asked first if it has files that App Builder hasn't seen. */
  connect(target: FolderTarget, isAgreed = false): void {
    // the person's own commands would run there, so this is never done for a workspace that they don't trust.
    if (!vscode.workspace.isTrusted) return;
    this.disconnect();
    const child = spawn(
      settings.cliPath(),
      connectArguments(target.path, target.projectId, isAgreed),
      {
        // the cli reads a .env file where it starts, which a workspace's own must never be.
        cwd: os.homedir(),
        env: connectEnvironment(process.env, target.rootUrl, target.apiKey),
        windowsHide: true,
      },
    );
    this.process = child;
    this.change({ state: "connecting", path: target.path });

    let stderr = "";
    let failure: string | undefined;
    let isExplained = false;
    let startError: NodeJS.ErrnoException | undefined;
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      stderr = (stderr + text).slice(-MAXIMUM_ERROR_LENGTH);
    });
    // writing to a command that has just ended is not an error of the extension's.
    child.stdin.on("error", () => undefined);
    createInterface({ input: child.stdout }).on("line", (line) => {
      const event = parseCliEvent(line);
      if (!event) return;
      log.info(`smarter app connect: ${event.event}: ${event.message}`);
      if (this.process !== child) return;
      if (event.event === "failed") {
        failure = event.code;
        isExplained = true;
      }
      const next = stateAfter(this.current, event);
      if (next !== this.current) this.change(next);
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      startError = error;
    });
    // "close" comes after the last line of the output was read, and after a command that couldn't start.
    child.on("close", () => {
      if (this.process !== child) return;
      this.process = undefined;
      if (failure === FOLDER_HAS_FILES) {
        void this.agree(target);
        return;
      }
      if (!isExplained) {
        this.change(explainExit(target.path, stderr, startError));
        log.warn(`smarter app connect ended: ${this.current.message}`);
      }
    });
  }

  /** Ask the person whether App Builder may read a folder's files, and connect it if they agree. */
  private async agree(target: FolderTarget): Promise<void> {
    this.change(NONE);
    const choice = await vscode.window.showWarningMessage(
      `${target.path} has files already. Connect it?`,
      {
        modal: true,
        detail:
          "App Builder will read them, and add the project's files to them. None of yours is replaced.",
      },
      "Connect",
    );
    if (choice === "Connect" && this.current === NONE)
      this.connect(target, true);
  }

  /** Disconnect the folder. Its files stay. */
  disconnect(): void {
    const child = this.process;
    this.process = undefined;
    if (child) {
      // the cli disconnects when its input ends, on every operating system.
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), STOP_MILLISECONDS);
      child.once("close", () => clearTimeout(timer));
    }
    if (this.current.state !== "none") this.change(NONE);
  }

  dispose(): void {
    this.disconnect();
    this.onDidChangeEmitter.dispose();
  }
}
