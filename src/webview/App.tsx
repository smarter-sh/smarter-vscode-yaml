/** What the sidebar shows, by the state that the extension sends. */
import { useEffect, useState } from "react";

import type { AppBuilderState } from "../core/appBuilder/protocol";
import { act, listen } from "./host";
import { Project } from "./Project";
import { Projects } from "./Projects";

export function App() {
  const [state, setState] = useState<AppBuilderState>({ screen: "loading" });
  useEffect(() => listen(setState), []);

  switch (state.screen) {
    case "loading":
      return (
        <p className="message" role="status">
          Loading…
        </p>
      );
    case "signIn":
      return (
        <div className="message">
          <h1>App Builder</h1>
          <p>
            Describe the AI app that you want, and App Builder designs it with
            you and writes its manifests, in a folder on this computer.
          </p>
          <p>It needs your API key for {state.host}.</p>
          <button type="button" onClick={() => act({ name: "setApiKey" })}>
            Set API Key
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => act({ name: "selectPlatform" })}
          >
            Select Platform
          </button>
        </div>
      );
    case "unsupported":
      return (
        <div className="message">
          <h1>App Builder</h1>
          <p>
            {state.host} doesn&apos;t offer App Builder to editors. It needs a
            newer version of Smarter, or its administrator has turned App
            Builder off.
          </p>
          <button type="button" onClick={() => act({ name: "selectPlatform" })}>
            Select Platform
          </button>
        </div>
      );
    case "error":
      return (
        <div className="message">
          <h1>App Builder</h1>
          <p role="alert">{state.message}</p>
          <button type="button" onClick={() => act({ name: "refresh" })}>
            Try Again
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => act({ name: "selectPlatform" })}
          >
            Select Platform
          </button>
        </div>
      );
    case "projects":
      return <Projects projects={state.projects} />;
    case "project":
      return <Project key={state.detail.project.id} {...state} />;
  }
}
