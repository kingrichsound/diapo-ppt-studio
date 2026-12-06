#!/usr/bin/env node
import { build, transform } from "esbuild";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const entry = path.join(root, "src", "ui", "app.ts");
const options = {
  bundle: true,
  format: "esm",
  target: ["es2022"],
  minify: true,
  write: false,
  logLevel: "silent",
};

let result;
try {
  result = await build({ ...options, entryPoints: [entry] });
} catch (error) {
  if (!error.errors?.some(({ text }) => text.startsWith("Cannot read directory "))) throw error;
  result = await build({
    ...options,
    stdin: { contents: fs.readFileSync(entry, "utf8"), sourcefile: entry, loader: "ts" },
    plugins: [{
      name: "node-file-resolution",
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, ({ path: specifier, importer }) => ({
          path: createRequire(path.isAbsolute(importer) ? importer : entry).resolve(specifier),
          namespace: "node-file",
        }));
        builder.onLoad({ filter: /.*/, namespace: "node-file" }, ({ path: file }) => ({
          contents: fs.readFileSync(file, "utf8"),
          loader: file.endsWith(".json") ? "json" : "js",
        }));
      },
    }],
  });
}

const jsCode = result.outputFiles[0].text;
const template = fs.readFileSync(path.join(root, "src", "ui", "index.html"), "utf8");
const marker = "<!--__APP_SCRIPT__-->";
if (!template.includes(marker)) {
  throw new Error(`Missing ${marker} placeholder in src/ui/index.html`);
}

let html = template;
const cssPath = path.join(root, "src", "ui", "styles.css");
const cssMarker = "<!--__APP_STYLE__-->";
if (html.includes(cssMarker)) {
  const css = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, "utf8") : "";
  html = html.replace(cssMarker, () => `<style>\n${css}\n</style>`);
}

const safeJs = jsCode.replace(/<\/script>/gi, "<\\/script>");
const finalHtml = html.replace(marker, () => `<script type="module">\n${safeJs}\n</script>`);

const match = finalHtml.match(/<script type="module">\n([\s\S]*?)\n<\/script>/);
if (!match) throw new Error("Failed to locate injected module script in output HTML");
await transform(match[1], { loader: "js", format: "esm", sourcefile: "dist/studio-ui.html#script" });

fs.mkdirSync(path.join(root, "dist"), { recursive: true });
fs.writeFileSync(path.join(root, "dist", "studio-ui.html"), finalHtml, "utf8");
console.log(`Built & syntax-verified dist/studio-ui.html (${(Buffer.byteLength(finalHtml, "utf8") / 1024).toFixed(1)} KB)`);
