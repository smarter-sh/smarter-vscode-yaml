/** One project: its folder, Secrets and manifests above, and the conversation with App Builder below. */
import { SmarterChat } from "@smarter.sh/ui-chat";
import type { MouseEvent } from "react";

import type { AppProjectDetail } from "../core/api";
import type {
  AppBuilderState,
  FolderConnectionState,
} from "../core/appBuilder/protocol";
import { act, fetchThroughExtension } from "./host";
import { Team } from "./Team";

type ProjectProps = Extract<AppBuilderState, { screen: "project" }>;

const MANIFEST_STATES: Record<
  AppProjectDetail["manifests"][number]["state"],
  string
> = {
  new: "not applied",
  modified: "changed",
  applied: "applied",
  deleted: "deleted",
};

/** Every link opens in the browser, or in this sidebar if it leads to another project. */
function followLink(event: MouseEvent) {
  const link =
    event.target instanceof Element ? event.target.closest("a") : null;
  const href = link?.getAttribute("href");
  // a link without an address, or to a file that the page made itself, e.g. a downloaded diagram, does what it did.
  if (!href || /^(#|blob:|data:)/.test(href)) return;
  event.preventDefault();
  event.stopPropagation();
  act({ name: "openLink", url: href });
}

function Folder({
  folder,
  remote,
  isTrusted,
}: {
  folder: FolderConnectionState;
  remote: AppProjectDetail["folder"];
  isTrusted: boolean;
}) {
  const connect = (label: string) => (
    <button
      type="button"
      className="link"
      onClick={() => act({ name: "connectFolder" })}
    >
      {label}
    </button>
  );
  const disconnect = (
    <button
      type="button"
      className="link"
      onClick={() => act({ name: "disconnectFolder" })}
    >
      Disconnect
    </button>
  );
  const conflicts = remote.conflicts.length > 0 && (
    <p className="warning">
      Changed here and on the platform: {remote.conflicts.join(", ")}. Ask App
      Builder to resolve it.
    </p>
  );
  if (!isTrusted)
    return (
      <p>
        App Builder can&apos;t work in a folder while this workspace is in
        Restricted Mode.{" "}
        <button
          type="button"
          className="link"
          onClick={() => act({ name: "trustWorkspace" })}
        >
          Manage trust
        </button>
      </p>
    );
  switch (folder.state) {
    case "connecting":
      return (
        <p role="status">
          Connecting {folder.path}… {disconnect}
        </p>
      );
    case "connected":
      return (
        <>
          <p>
            <span className="dot connected" /> {folder.path} {disconnect}
          </p>
          {folder.message && <p className="warning">{folder.message}</p>}
          {conflicts}
        </>
      );
    case "unreachable":
      return (
        <p className="warning" role="status">
          {folder.message} {disconnect}
        </p>
      );
    case "failed":
      return (
        <p className="warning" role="alert">
          {folder.message}{" "}
          {folder.needsCli && (
            <button
              type="button"
              className="link"
              onClick={() => act({ name: "installCli" })}
            >
              Get the smarter cli
            </button>
          )}{" "}
          {connect("Try again")}
        </p>
      );
    case "none":
      if (remote.isConnected)
        return (
          <>
            <p>
              <span className="dot connected" /> {remote.name} on{" "}
              {remote.computer}, connected by another program.
            </p>
            {conflicts}
          </>
        );
      return (
        <p>
          No folder is connected.{" "}
          {connect(remote.name ? "Connect it again" : "Connect a folder")}
        </p>
      );
  }
}

export function Project({
  detail,
  chatUrl,
  folder,
  isTrusted,
  activity,
}: ProjectProps) {
  const { project, chat, manifests, secrets, designPath, files, team } = detail;
  const missing = secrets.filter(({ isSaved }) => !isSaved);
  const pendingManifests = manifests.filter(
    ({ state }) => state === "new" || state === "modified",
  );
  const hasDesign = files.some(({ path }) => path === designPath);
  return (
    <div className="open-project">
      <header>
        <h1>{project.name}</h1>
        <Folder folder={folder} remote={detail.folder} isTrusted={isTrusted} />
        {missing.map(({ name, description }) => (
          <p key={name} className="warning">
            The app needs the Secret {name}. {description}{" "}
            <button
              type="button"
              className="link"
              onClick={() => act({ name: "saveSecret", secret: name })}
            >
              Enter it
            </button>
          </p>
        ))}
        <div className="commands">
          {hasDesign && (
            <button
              type="button"
              className="link"
              onClick={() => act({ name: "openFile", path: designPath })}
            >
              Design document
            </button>
          )}
          {pendingManifests.length > 0 && (
            <button
              type="button"
              className="link"
              onClick={() => act({ name: "apply" })}
            >
              Apply ({pendingManifests.length})…
            </button>
          )}
        </div>
        {manifests.length > 0 && (
          <details>
            <summary>Manifests ({manifests.length})</summary>
            <ul>
              {manifests.map(({ id, path, kind, name, state, error }) => (
                <li key={id}>
                  <button
                    type="button"
                    className="link"
                    disabled={state === "deleted"}
                    onClick={() => act({ name: "openFile", path })}
                  >
                    {kind} {name}
                  </button>{" "}
                  <small>{MANIFEST_STATES[state]}</small>
                  {error && <p className="warning">{error}</p>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </header>
      {/* the links in the chat are what the person clicks. */}
      <div className="chat" onClickCapture={followLink}>
        <SmarterChat
          key={chat.sessionKey}
          apiUrl={chatUrl}
          sessionKey={chat.sessionKey}
          historyKey={chat.historyKey}
          layout="thread"
          banter={false}
          fetch={fetchThroughExtension}
          messageNotice={
            <Team
              team={team}
              activity={activity}
              isReporting={chat.isReporting}
            />
          }
        />
      </div>
    </div>
  );
}
