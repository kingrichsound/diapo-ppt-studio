#!/usr/bin/env node
/**
 * Runs a Python script strictly inside the project-local .venv.
 */
import { spawnSync } from "node:child_process";
import { delimiter, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findVenvPython } from "./ppt-tools.mjs";

const engineDir = dirname(fileURLToPath(import.meta.url));
const pluginRoot = resolve(engineDir, "..");
const dataDir = process.env.AGY_PPT_DATA_DIR?.trim() || pluginRoot;
const py = findVenvPython(dataDir);
if (!py) {
  console.error("[FAIL] Plugin Python .venv not found. Run setup/ppt_doctor first.");
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("Usage: node engine/run-python.mjs <script.py> [args...]");
  process.exit(1);
}

const existingPyPath = process.env.PYTHONPATH ? `${delimiter}${process.env.PYTHONPATH}` : "";
const res = spawnSync(py, args, {
  cwd: process.cwd(),
  stdio: "inherit",
  env: {
    ...process.env,
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
    PYTHONPATH: `${engineDir}${existingPyPath}`,
    AGY_PPT_DATA_DIR: dataDir,
    UV_CACHE_DIR: resolve(dataDir, ".cache/uv"),
  },
});

if (res.error) {
  console.error(`[FAIL] Could not launch Python: ${res.error.message}`);
  process.exit(1);
}
process.exit(res.status ?? 1);
