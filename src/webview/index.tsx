/** App Builder's sidebar: the webview that src/appBuilder/view.ts shows. */
import { createRoot } from "react-dom/client";
import "@smarter.sh/ui-chat/dist/ui-chat.css";
import "katex/dist/katex.min.css";

import { App } from "./App";
import "./styles.css";

// Smarter Chat offers the microphone if the page has one. VS Code doesn't let a webview use it.
Object.defineProperty(navigator, "mediaDevices", { value: undefined });

createRoot(document.getElementById("root")!).render(<App />);
