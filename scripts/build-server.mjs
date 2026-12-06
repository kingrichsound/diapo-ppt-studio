#!/usr/bin/env node
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export async function buildServer(outfile = "dist/server.mjs") {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const entry = resolve(root, "src/server.mjs");
  const options = {
    absWorkingDir: root,
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    minify: true,
    banner: {
      js: 'import { createRequire as createBundleRequire } from "node:module"; const require = createBundleRequire(import.meta.url);',
    },
    logLevel: "silent",
  };
  try {
    return await build({ ...options, entryPoints: [entry] });
  } catch (error) {
    if (!error.errors?.some(({ text }) => text.startsWith("Cannot read directory "))) throw error;
    // Node can resolve files directly when esbuild cannot list an ancestor directory.
    return build({
      ...options,
      stdin: { contents: readFileSync(entry, "utf8"), sourcefile: entry },
      plugins: [{
        name: "node-file-resolution",
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, ({ path: specifier, importer }) => (
            isBuiltin(specifier) ? { path: specifier, external: true } : {
              path: createRequire(isAbsolute(importer) ? importer : entry).resolve(specifier),
              namespace: "node-file",
            }
          ));
          builder.onLoad({ filter: /.*/, namespace: "node-file" }, ({ path: file }) => ({
            contents: readFileSync(file, "utf8"),
            loader: file.endsWith(".json") ? "json" : "js",
          }));
        },
      }],
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await buildServer();
