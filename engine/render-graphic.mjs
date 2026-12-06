#!/usr/bin/env node
/** Render a local HTML/SVG document with a dedicated browser and static asset scope. */
import { execFile, spawn, spawnSync } from "node:child_process";
import { closeSync, constants, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { findBrowser, findVenvPython, isFile, readPngSize } from "./ppt-tools.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};
const WINDOWS_HELPER = fileURLToPath(new URL("./graphic_windows.py", import.meta.url));
const execAsset = promisify(execFile);
const nativePath = realpathSync.native;

function parseArgs(args) {
  const opts = { width: 1600, height: 900, scale: 2, transparent: false };
  const options = { "-o": "out", "--out": "out", "--root": "root",
    "--width": "width", "--height": "height", "--scale": "scale" };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--transparent") opts.transparent = true;
    else if (Object.hasOwn(options, arg) && args[i + 1] && !args[i + 1].startsWith("-")) {
      opts[options[arg]] = args[++i];
    } else if (!arg.startsWith("-") && !opts.input) opts.input = arg;
    else throw new Error("Unexpected argument: " + arg);
  }
  if (!opts.input || !opts.out) {
    throw new Error("Usage: npm run graphic -- <diagram.html> -o <out.png> [--root <assets-base>] [--width 1600] [--height 900] [--scale 2] [--transparent]");
  }
  for (const [key, min, max] of [["width", 64, 7680], ["height", 64, 4320], ["scale", 1, 4]]) {
    const number = Number(opts[key]);
    if (!Number.isFinite(number) || (key !== "scale" && !Number.isInteger(number)) || number < min || number > max) {
      throw new Error("Invalid --" + key + ": expected " + min + ".." + max);
    }
    opts[key] = number;
  }
  return opts;
}

export function within(root, target) {
  // path.relative compares Windows path segments without regard to case.
  const fromRoot = relative(root, target);
  return !isAbsolute(fromRoot) && fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`);
}

function sensitive(path) {
  return path.split(/[\\/]/).some((segment) => /^(?:\.env(?:\.|$)|\.git(?:$|[.-])|\.ssh$)/i.test(segment));
}

function serveScope(project, input, explicitRoot) {
  const dir = dirname(input);
  const decks = resolve(project, "decks");
  const deckRel = relative(decks, input).split(sep);
  const inDeck = within(decks, input) && deckRel.length > 1;
  const root = explicitRoot ? resolve(explicitRoot)
    : inDeck ? join(decks, deckRel[0])
      : basename(dir).toLowerCase() === "src" ? dirname(dir) : dir;
  const realRoot = nativePath(root);
  if (!statSync(realRoot).isDirectory()) throw new Error("The static root must be a directory");
  const entry = nativePath(input);
  if ([root, realRoot, input, entry].some(sensitive)) throw new Error("Sensitive path is outside the static scope");
  if (!within(root, input) || !within(realRoot, entry)) throw new Error("Input is outside the static root");
  const roots = explicitRoot ? [root] : [dir, join(root, "assets")];
  const allowed = roots.flatMap((path) => {
    try {
      const real = nativePath(path);
      return within(realRoot, real) ? [{ path, real }] : [];
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
      throw error;
    }
  });
  if (!allowed.some(({ path, real }) => within(path, input) && within(real, entry))) {
    throw new Error("Input is outside the allowed static directories");
  }
  return { root, realRoot, allowed };
}

function parseRequestPath(url) {
  const raw = (url || "").split("?", 1)[0];
  if (!raw.startsWith("/")) throw 400;
  if (raw.startsWith("//")) throw 403;
  let segments;
  try {
    segments = raw.slice(1).split("/").map((segment) => decodeURIComponent(segment));
  } catch {
    throw 400;
  }
  if (segments.some((segment) => /[\x00-\x1f\x7f]/.test(segment))) throw 400;
  if (segments.some((segment) => segment === ".." || segment === "." || sensitive(segment) ||
      /[\\/:]|[. ]$/.test(segment) || isAbsolute(segment))) throw 403;
  return segments;
}

async function readAsset(mode, real, scope, allowed) {
  if (process.platform === "win32") {
    const python = scope.python || findVenvPython();
    if (!python) throw new Error("Project Python is unavailable");
    try {
      const { stdout } = await execAsset(python,
        [WINDOWS_HELPER, "file", mode, real, scope.realRoot, ...allowed.map((entry) => entry.real)],
        { encoding: "buffer", windowsHide: true, timeout: 10000, maxBuffer: 128 * 1024 * 1024 });
      return stdout;
    } catch (error) {
      if (error.code === 3) throw 403;
      if (error.code === 4) throw 404;
      throw error;
    }
  }
  const fd = openSync(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || opened.nlink !== 1n) throw 403;
    if (process.platform === "linux") {
      if (nativePath("/proc/self/fd/" + fd) !== real) throw 403;
    } else {
      const current = statSync(real, { bigint: true });
      if (nativePath(real) !== real || current.dev !== opened.dev || current.ino !== opened.ino) throw 403;
    }
    return mode === "HEAD" ? undefined : readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

export async function startStaticServer(scope) {
  const server = createServer(async (request, reply) => {
    const fail = (status) => reply.writeHead(status, { "Content-Type": "text/plain" })
      .end({ 400: "Bad request path", 403: "Forbidden path", 404: "Resource not found", 500: "Resource read failed" }[status]);
    try {
      if (!["GET", "HEAD"].includes(request.method)) return fail(400);
      const parts = parseRequestPath(request.url);
      const target = resolve(scope.root, ...parts);
      if (!within(scope.root, target)) return fail(403);
      const allowed = scope.allowed.filter(({ path }) => within(path, target));
      if (!allowed.length) return fail(403);
      const real = nativePath(target);
      if (sensitive(real) || !within(scope.realRoot, real) ||
          !allowed.some((entry) => within(entry.real, real))) return fail(403);
      const data = await readAsset(request.method, real, scope, allowed);
      reply.writeHead(200, { "Content-Type": MIME[extname(real).toLowerCase()] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff" }).end(data);
    } catch (error) {
      if (typeof error === "number") return fail(error);
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return fail(404);
      if (["EACCES", "EPERM", "ELOOP"].includes(error.code)) return fail(403);
      return fail(500);
    }
  });
  // Chromium uses this same listener as a deny-only proxy for every other origin.
  const rejectTunnel = (_request, socket) => {
    socket.on("error", () => {});
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  };
  server.on("connect", rejectTunnel);
  server.on("upgrade", rejectTunnel);
  await new Promise((done, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", done);
  });
  return server;
}

class Cdp {
  constructor(url, onEvent) {
    this.ws = new WebSocket(url);
    this.pending = new Map();
    this.nextId = 1;
    this.ready = new Promise((done, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out connecting to browser WebSocket")), 5000);
      this.ws.addEventListener("open", () => { clearTimeout(timer); done(); }, { once: true });
      const fail = () => { clearTimeout(timer); reject(new Error("Browser WebSocket disconnected")); };
      this.ws.addEventListener("error", fail, { once: true });
      this.ws.addEventListener("close", fail, { once: true });
    });
    const disconnected = () => {
      for (const { reject } of this.pending.values()) reject(new Error("Browser WebSocket disconnected"));
    };
    this.ws.addEventListener("error", disconnected);
    this.ws.addEventListener("close", disconnected);
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      const request = this.pending.get(message.id);
      if (!request) {
        if (message.method) onEvent(message);
        return;
      }
      if (message.error) request.reject(new Error(request.method + ": " + message.error.message));
      else request.done(message.result);
    });
  }

  send(method, params = {}, sessionId, timeout = 10000) {
    return new Promise((resolve, reject) => {
      if (this.ws.readyState !== WebSocket.OPEN) return reject(new Error("Browser WebSocket is closed: " + method));
      const id = this.nextId++;
      const finish = (callback) => (value) => {
        clearTimeout(timer);
        this.pending.delete(id);
        callback(value);
      };
      const request = { method, done: finish(resolve), reject: finish(reject) };
      const timer = setTimeout(() => request.reject(new Error("CDP timeout: " + method)), timeout);
      this.pending.set(id, request);
      try {
        this.ws.send(JSON.stringify({ id, method, params, sessionId }));
      } catch (error) {
        request.reject(error);
      }
    });
  }
}

async function browserEndpoint(profile, state) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (state.error) throw state.error;
    if (state.stopped) throw new Error("Browser exited before publishing its CDP port" +
      (state.diagnostic?.trim() ? ": " + state.diagnostic.trim() : ""));
    try {
      const [port, path] = readFileSync(join(profile, "DevToolsActivePort"), "utf8").trim().split(/\r?\n/);
      if (!/^\d{1,5}$/.test(port) || Number(port) > 65535 || !/^\/devtools\/browser\/[\w-]+$/.test(path)) {
        throw new Error("Incomplete DevToolsActivePort");
      }
      const host = "127.0.0.1:" + port;
      const response = await fetch("http://" + host + "/json/version", { signal: AbortSignal.timeout(1000) });
      if (response.ok) {
        const { webSocketDebuggerUrl } = await response.json();
        if (webSocketDebuggerUrl === "ws://" + host + path) return webSocketDebuggerUrl;
      }
    } catch {
      // The profile file and HTTP endpoint may become ready at different times.
    }
    await delay(100);
  }
  throw new Error("Timed out waiting for the browser's DevToolsActivePort endpoint");
}

async function stopBrowser(cdp, child, state, profile) {
  try {
    if (cdp?.ws.readyState === WebSocket.OPEN) {
      await cdp.send("Browser.close", {}, undefined, 1500).catch(() => {});
    }
  } finally {
    try { cdp?.ws.close(); } catch {}
    try {
      if (child && process.platform === "win32") {
        child.stdin.end();
        for (let i = 0; i < 45 && !state.stopped; i++) await delay(100);
        // The supervisor's job handle also kills its browser tree if the supervisor is terminated.
        if (!state.stopped) child.kill("SIGKILL");
      } else if (child?.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch (error) {
          if (error.code !== "ESRCH") throw error;
        }
      }
      if (child) {
        for (let i = 0; i < 30 && !state.stopped; i++) await delay(100);
        if (!state.stopped) throw new Error("Browser supervisor did not exit");
      }
    } finally {
      if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 25, retryDelay: 100 });
    }
  }
}

function allowNetwork(raw, origin) {
  const url = new URL(raw);
  return ["data:", "blob:", "about:"].includes(url.protocol) || url.origin === origin;
}

async function capture(cdp, events, url, opts) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => cdp.send(method, params, sessionId);
  await send("Page.enable");
  await send("Page.setLifecycleEventsEnabled", { enabled: true });
  await send("Network.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: opts.width, height: opts.height, deviceScaleFactor: opts.scale, mobile: false,
  });
  if (opts.transparent) await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  const nav = await send("Page.navigate", { url });
  if (nav.errorText || !nav.loaderId) throw new Error("Page navigation failed: " + (nav.errorText || "no document"));
  const eventOf = (message, method) => message.sessionId === sessionId && message.method === method;
  const deadline = Date.now() + 15000;
  while (!events.some((event) => eventOf(event, "Page.lifecycleEvent") &&
      event.params.loaderId === nav.loaderId && event.params.name === "load")) {
    if (Date.now() >= deadline) throw new Error("Timed out loading diagram");
    if (cdp.ws.readyState !== WebSocket.OPEN) throw new Error("Browser disconnected while loading diagram");
    await delay(50);
  }
  const smoothInject = opts.transparent
    ? `(() => {
        const css = "html, body, * { -webkit-font-smoothing: antialiased !important; text-rendering: geometricPrecision; }";
        if (document.head) {
          const s = document.createElement("style");
          s.setAttribute("data-agy-transparent-fix", "1");
          s.textContent = css;
          document.head.appendChild(s);
        } else if (document.documentElement) {
          const s = document.createElementNS("http://www.w3.org/2000/svg", "style");
          s.setAttribute("data-agy-transparent-fix", "1");
          s.textContent = css;
          document.documentElement.appendChild(s);
        }
      })(); `
    : "";
  const ready = await send("Runtime.evaluate", {
    expression: `(async () => { ${smoothInject}await document.fonts?.ready; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return location.href; })()`,
    awaitPromise: true, returnByValue: true,
  });
  if (ready.exceptionDetails || ready.result?.value !== url) throw new Error("Diagram did not finish at the requested page");
  const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  const requests = new Map();
  for (const event of events) {
    const p = event.params;
    if (eventOf(event, "Network.requestWillBeSent")) requests.set(p.requestId, p.request.url);
    if (eventOf(event, "Network.responseReceived") && p.response.status >= 400) {
      const automaticFavicon = p.type === "Other" && p.response.url === new URL("/favicon.ico", url).href;
      if (!automaticFavicon) throw new Error("Resource HTTP " + p.response.status + ": " + p.response.url);
    }
    if (eventOf(event, "Network.loadingFailed") && !p.canceled) {
      throw new Error("Resource load failed: " + (requests.get(p.requestId) || p.type) + " (" + p.errorText + ")");
    }
    if (eventOf(event, "Runtime.exceptionThrown")) {
      throw new Error("Diagram JavaScript failed: " + event.params.exceptionDetails.text);
    }
  }
  return Buffer.from(shot.data, "base64");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const project = process.cwd();
  const input = resolve(project, opts.input);
  const out = resolve(project, opts.out);
  if (!isFile(input)) throw new Error("HTML/SVG input is not a file: " + input);
  if (extname(out).toLowerCase() !== ".png") throw new Error("Output must be a .png file");
  const scope = serveScope(project, input, opts.root);
  const browser = findBrowser();
  const windows = process.platform === "win32";
  const dataDir = process.env.AGY_PPT_DATA_DIR?.trim() || project;
  const python = (windows || opts.transparent) && findVenvPython(dataDir);
  if ((windows || opts.transparent) && !python) throw new Error("Python .venv not initialized. Run ppt_doctor or setup first.");
  scope.python = python;
  mkdirSync(dirname(out), { recursive: true });
  const cache = resolve(dataDir, ".cache");
  mkdirSync(cache, { recursive: true });
  const staged = out + "." + randomUUID() + ".tmp";
  let server, profile, child, cdp, info;
  const state = {};
  try {
    server = await startStaticServer(scope);
    profile = mkdtempSync(join(cache, "graphic-chrome-"));
    const host = "127.0.0.1:" + server.address().port;
    const origin = "http://" + host;
    const browserArgs = [
      "--headless=new", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
      "--disable-background-networking", "--disable-quic", "--disable-extensions",
      ...(opts.transparent ? ["--disable-lcd-text"] : []),
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      "--proxy-server=http://" + host, "--proxy-bypass-list=<-loopback>;" + host,
      "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank",
    ];
    child = windows
      ? spawn(python, [WINDOWS_HELPER, "browser", browser, ...browserArgs],
        { stdio: ["pipe", "ignore", "pipe"], windowsHide: true })
      : spawn(browser, browserArgs, { stdio: "ignore", detached: true });
    child.stdin?.on("error", () => {});
    child.stderr?.on("data", (chunk) => { state.diagnostic = ((state.diagnostic || "") + chunk).slice(-2500); });
    child.once("error", (error) => { state.error = error; });
    child.once("close", () => { state.stopped = true; });
    const events = [];
    let networkError;
    cdp = new Cdp(await browserEndpoint(profile, state), (event) => {
      if (event.method === "Fetch.requestPaused") {
        const { requestId, request } = event.params;
        const allowed = allowNetwork(request.url, origin);
        if (!allowed) networkError ??= new Error("External network request blocked by the graphic renderer");
        const method = allowed ? "Fetch.continueRequest" : "Fetch.failRequest";
        cdp.send(method, { requestId, ...(allowed ? {} : { errorReason: "BlockedByClient" }) }, event.sessionId)
          .catch((error) => { networkError ??= error; });
      }
      if (events.length < 100000) events.push(event);
    });
    await cdp.ready;
    const entry = relative(scope.root, input).split(sep).map(encodeURIComponent).join("/");
    const url = origin + "/" + entry;
    let screenshot;
    try {
      screenshot = await capture(cdp, events, url, opts);
    } catch (error) {
      throw networkError || error;
    }
    if (networkError) throw networkError;
    writeFileSync(staged, screenshot);
    info = readPngSize(staged);
    const expectedW = Math.round(opts.width * opts.scale);
    const expectedH = Math.round(opts.height * opts.scale);
    if (info?.width !== expectedW || info?.height !== expectedH) {
      throw new Error("Unexpected PNG dimensions; expected " + expectedW + "x" + expectedH);
    }
    if (opts.transparent) {
      const alpha = spawnSync(python, ["-c",
        "from PIL import Image; import sys; im = Image.open(sys.argv[1]); sys.exit(0 if im.convert('RGBA').getchannel('A').getextrema()[0] < 255 else 2)",
        staged], { timeout: 15000, windowsHide: true });
      if (alpha.status === 2) throw new Error("PNG contains no transparent pixels (alpha < 255). Remove the opaque page background.");
      if (alpha.status !== 0) throw new Error("Pillow could not verify PNG transparency");
    }
  } catch (error) {
    rmSync(staged, { force: true });
    throw error;
  } finally {
    try {
      await stopBrowser(cdp, child, state, profile);
    } catch (error) {
      rmSync(staged, { force: true });
      throw error;
    } finally {
      if (server) {
        server.closeAllConnections();
        await new Promise((done) => server.close(done));
      }
    }
  }
  try {
    renameSync(staged, out);
  } finally {
    rmSync(staged, { force: true });
  }
  console.log("[OK] Rendered " + info.width + "x" + info.height +
    (opts.transparent ? " with verified transparent pixels: " : ": ") + out);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error("[FAIL]", error.message || error);
    process.exitCode = 1;
  });
}
