import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const PLUGIN_ROOT = resolve(__dirname, "..");
export const ENGINE_DIR = join(PLUGIN_ROOT, "engine");
export const UI_DIST_PATH = join(PLUGIN_ROOT, "dist", "studio-ui.html");

export function resolveDataDir(argv = process.argv.slice(2)) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--data-dir" && argv[i + 1]) {
      return resolve(argv[i + 1]);
    }
    if (arg.startsWith("--data-dir=")) {
      return resolve(arg.slice("--data-dir=".length));
    }
  }
  if (process.env.AGY_PPT_DATA_DIR?.trim()) {
    return resolve(process.env.AGY_PPT_DATA_DIR.trim());
  }
  return join(homedir(), ".gemini", "antigravity", "plugin_data", "agy-ppt-studio");
}

export function ensureDir(dirPath) {
  mkdirSync(dirPath, { recursive: true });
  return dirPath;
}

export function getRegistryPath(dataDir) {
  return join(ensureDir(dataDir), "projects-registry.json");
}

export function getSettingsPath(dataDir) {
  return join(ensureDir(dataDir), "settings.json");
}
