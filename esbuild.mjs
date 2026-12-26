// Bundle the extension into dist/extension.js, and App Builder's webview into dist/webview/, with their
// dependencies, for a small, fast-loading vsix.
import { rm } from "node:fs/promises";

import * as esbuild from "esbuild";

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");

const shared = {
  bundle: true,
  minify: production,
  sourcemap: !production,
  sourcesContent: false,
  logLevel: "info",
};

const extension = {
  ...shared,
  entryPoints: ["src/extension.ts"],
  format: "cjs",
  platform: "node",
  target: "node20",
  outfile: "dist/extension.js",
  external: ["vscode"],
};

// Smarter Chat loads what it seldom needs, e.g. Mermaid for diagrams, when it needs it: each is a chunk.
const webview = {
  ...shared,
  entryPoints: ["src/webview/index.tsx"],
  tsconfig: "src/webview/tsconfig.json",
  format: "esm",
  splitting: true,
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  outdir: "dist/webview",
  chunkNames: "chunks/[name]-[hash]",
  assetNames: "assets/[name]-[hash]",
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".woff2": "file", ".woff": "file", ".ttf": "file" },
};

// the chunks' names change with their content, so the last build's would stay.
await rm("dist/webview", { recursive: true, force: true });
const contexts = await Promise.all([
  esbuild.context(extension),
  esbuild.context(webview),
]);

for (const context of contexts) {
  if (watch) {
    await context.watch();
  } else {
    await context.rebuild();
    await context.dispose();
  }
}
