import { execFile } from "node:child_process";
import { delimiter, join, resolve } from "node:path";
import { promisify } from "node:util";
import { findBrowser, findVenvPython, isFile } from "../engine/ppt-tools.mjs";
import { ENGINE_DIR, PLUGIN_ROOT, ensureDir } from "./paths.mjs";

const execFileAsync = promisify(execFile);

const venvInitPromises = new Map();
const readyVenvs = new Map();
const pythonImports = "import pptx, PIL, defusedxml, lxml.etree";

function probePython(dataDir, python, command = pythonImports) {
  return execFileAsync(python, ["-c", command], {
    env: buildEngineEnv(dataDir), timeout: 15_000, windowsHide: true,
  });
}

export function buildEngineEnv(dataDir, extra = {}) {
  const existingPyPath = process.env.PYTHONPATH ? `${delimiter}${process.env.PYTHONPATH}` : "";
  return {
    ...process.env,
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONPATH: `${ENGINE_DIR}${existingPyPath}`,
    AGY_PPT_DATA_DIR: dataDir,
    UV_PROJECT_ENVIRONMENT: join(dataDir, ".venv"),
    UV_CACHE_DIR: join(dataDir, ".cache", "uv"),
    UV_PYTHON_INSTALL_DIR: join(dataDir, ".cache", "uv", "python"),
    ...extra,
  };
}

export async function ensurePythonEnv(dataDir) {
  dataDir = resolve(dataDir);
  const pending = venvInitPromises.get(dataDir);
  if (pending) return pending;
  const existing = findVenvPython(dataDir);
  if (existing && readyVenvs.get(dataDir) === existing) return existing;

  const venvInitPromise = (async () => {
    if (existing) {
      try {
        await probePython(dataDir, existing);
        readyVenvs.set(dataDir, existing);
        return existing;
      } catch {
        // Retry setup when an earlier sync left an incomplete environment.
      }
    }
    readyVenvs.delete(dataDir);
    ensureDir(dataDir);
    try {
      await execFileAsync("uv", ["--no-config", "sync", "--locked", "--project", PLUGIN_ROOT], {
        cwd: PLUGIN_ROOT,
        env: buildEngineEnv(dataDir),
        timeout: 240_000,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
      });
    } catch (err) {
      const detail = err?.stderr?.trim() || err?.stdout?.trim() || err?.message || String(err);
      throw new Error(`Failed to initialize plugin Python .venv via uv: ${detail}`);
    }
    const py = findVenvPython(dataDir);
    if (!py) {
      throw new Error(`uv sync completed but Python binary was not found under ${join(dataDir, ".venv")}`);
    }
    try {
      await probePython(dataDir, py);
    } catch (err) {
      throw new Error(`uv sync completed but the Python dependencies could not be imported: ${err.message}`);
    }
    readyVenvs.set(dataDir, py);
    return py;
  })().finally(() => venvInitPromises.delete(dataDir));
  venvInitPromises.set(dataDir, venvInitPromise);
  return venvInitPromise;
}

export async function runEnginePython(dataDir, scriptName, args = [], options = {}) {
  const py = await ensurePythonEnv(dataDir);
  const scriptPath = isFile(scriptName) ? resolve(scriptName) : join(ENGINE_DIR, scriptName);
  const cwd = options.cwd || process.cwd();
  const timeout = options.timeoutMs ?? 240_000;
  try {
    const { stdout, stderr } = await execFileAsync(py, [scriptPath, ...args], {
      cwd,
      env: buildEngineEnv(dataDir, options.env),
      timeout,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (err) {
    const stdout = typeof err?.stdout === "string" ? err.stdout.trim() : "";
    const stderr = typeof err?.stderr === "string" ? err.stderr.trim() : "";
    const message = stderr || stdout || err?.message || String(err);
    if (options.returnFailure) return { ok: false, stdout, stderr: stderr || err?.message || String(err) };
    throw new Error(message);
  }
}

export async function runUserPython(dataDir, scriptPath, args = [], options = {}) {
  return runEnginePython(dataDir, resolve(scriptPath), args, options);
}

export async function runRenderGraphic(dataDir, { input, out, root, width, height, scale, transparent }, cwd) {
  await ensurePythonEnv(dataDir);
  const cliArgs = [join(ENGINE_DIR, "render-graphic.mjs"), resolve(input), "-o", resolve(out)];
  if (root) cliArgs.push("--root", resolve(root));
  if (width) cliArgs.push("--width", String(width));
  if (height) cliArgs.push("--height", String(height));
  if (scale) cliArgs.push("--scale", String(scale));
  if (transparent) cliArgs.push("--transparent");
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, cliArgs, {
      cwd: cwd || process.cwd(),
      env: buildEngineEnv(dataDir),
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (err) {
    const stdout = typeof err?.stdout === "string" ? err.stdout.trim() : "";
    const stderr = typeof err?.stderr === "string" ? err.stderr.trim() : "";
    throw new Error(stderr || stdout || err?.message || String(err));
  }
}

export async function inspectDeckShapes(dataDir, deckPath, slideNumber = 0) {
  const args = [resolve(deckPath)];
  if (slideNumber > 0) args.push("--slide", String(slideNumber));
  const { stdout } = await runEnginePython(dataDir, "inspect-deck-shapes.py", args, { timeoutMs: 60_000 });
  return JSON.parse(stdout);
}

export async function pickNativePath(dataDir, { mode, initialDir, title }) {
  if (!["workspace", "folder", "template", "pptx"].includes(mode)) {
    throw new RangeError(`Unsupported native path picker mode: ${mode}`);
  }
  if (process.platform !== "win32") {
    return { canceled: true, path: null, unsupported: true, message: "Native path picker requires Windows" };
  }
  const args = [
    "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass",
    "-File", join(ENGINE_DIR, "pick-path.ps1"), "-Mode", mode,
  ];
  if (initialDir) args.push("-InitialDir", resolve(initialDir));
  if (title) args.push("-Title", title);
  const { stdout } = await execFileAsync("powershell.exe", args, {
    env: buildEngineEnv(dataDir), windowsHide: true,
  });
  return JSON.parse(stdout);
}

export async function runDoctor(dataDir, { autoSetup = false } = {}) {
  const checks = [];
  let pythonPath = findVenvPython(dataDir);
  if (autoSetup) {
    try {
      pythonPath = await ensurePythonEnv(dataDir);
    } catch (err) {
      pythonPath = null;
      checks.push({ name: "python_venv", ok: false, detail: err.message });
    }
  }
  if (pythonPath) {
    try {
      const { stdout } = await probePython(dataDir, pythonPath,
        `${pythonImports}; print(f'python-pptx {pptx.__version__}, Pillow {PIL.__version__}, lxml {lxml.__version__}')`);
      checks.push({ name: "python_venv", ok: true, detail: `${stdout.trim()} (${pythonPath})` });
    } catch (err) {
      checks.push({ name: "python_venv", ok: false, detail: err.message });
    }
  } else if (!checks.some((c) => c.name === "python_venv")) {
    checks.push({ name: "python_venv", ok: false, detail: `Missing .venv under ${dataDir}. Pass auto_setup=true to initialize via uv.` });
  }

  try {
    const browser = findBrowser();
    checks.push({ name: "headless_browser", ok: true, detail: browser });
  } catch (err) {
    checks.push({ name: "headless_browser", ok: false, detail: err.message });
  }

  if (process.platform === "win32") {
    try {
      const { stdout } = await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(ENGINE_DIR, "find-powerpoint.ps1")],
        { timeout: 15_000, windowsHide: true }
      );
      const ok = Boolean(stdout?.trim());
      checks.push({ name: "powerpoint_com", ok, detail: ok ? stdout.trim() : "PowerPoint LocalServer32 not found" });
    } catch (err) {
      checks.push({ name: "powerpoint_com", ok: false, detail: err.message });
    }
  } else {
    checks.push({ name: "powerpoint_com", ok: true, detail: "Optional on non-Windows (COM skipped)" });
  }

  try {
    const { stdout } = await execFileAsync("git", ["--version"], { timeout: 10_000, windowsHide: true });
    checks.push({ name: "git", ok: true, detail: stdout.trim() });
  } catch (err) {
    checks.push({ name: "git", ok: false, detail: "git not found (source versioning disabled)" });
  }

  return {
    ok: checks.every((c) => c.ok),
    pluginRoot: PLUGIN_ROOT,
    dataDir,
    checks,
  };
}
