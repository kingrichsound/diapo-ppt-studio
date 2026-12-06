import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

export function isFile(filePath) {
  try {
    return Boolean(filePath && statSync(filePath).isFile());
  } catch {
    return false;
  }
}

export function findVenvPython(root) {
  const roots = root ? [root] : [process.env.AGY_PPT_DATA_DIR?.trim(), process.cwd()].filter(Boolean);
  for (const base of roots) {
    const candidates = [
      resolve(base, ".venv/Scripts/python.exe"),
      resolve(base, ".venv/bin/python"),
    ];
    for (const p of candidates) {
      if (isFile(p)) return p;
    }
  }
  return "";
}

export function findBrowser() {
  const envPath = process.env.CHROME_PATH?.trim();
  if (envPath) {
    if (isFile(envPath)) return resolve(envPath);
    throw new Error(`CHROME_PATH does not point to an executable file: ${envPath}`);
  }
  const candidates = [
    `${process.env.ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`,
    `${process.env["ProgramFiles(x86)"]}\\Google\\Chrome\\Application\\chrome.exe`,
    `${process.env.LocalAppData}\\Google\\Chrome\\Application\\chrome.exe`,
    `${process.env["ProgramFiles(x86)"]}\\Microsoft\\Edge\\Application\\msedge.exe`,
    `${process.env.ProgramFiles}\\Microsoft\\Edge\\Application\\msedge.exe`,
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  for (const p of candidates) {
    if (isFile(p)) return p;
  }
  throw new Error("Chrome or Edge executable not found. Install Chrome/Edge or set CHROME_PATH.");
}

export function readDotEnv(envPath) {
  const vars = {};
  if (!isFile(envPath)) return vars;
  const text = readFileSync(envPath, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) vars[key] = val;
  }
  return vars;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function readPngSize(filePath) {
  if (!existsSync(filePath)) return null;
  const buf = readFileSync(filePath);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG)) return null;
  if (buf.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bytes: buf.length,
  };
}
