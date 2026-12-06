import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync, lstatSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { ensureDir, getRegistryPath, getSettingsPath } from "./paths.mjs";

const WORKSPACE_FILE = /\.pptstudio\.json$/i;
const ANNOTATIONS = ".ppt-studio/annotations.json";
const SNAPSHOTS = ".ppt-studio/snapshots";
const TEXT_SOURCES = ["src", "outline.md", "brief.md"];
const TEMPLATE_MAPS = ":(glob)template/*.template-map.json";
const GIT_IGNORE = [
  "output/", ".ppt-studio/snapshots/", "template/*.[pP][pP][tT][xX]",
  "template/*.[pP][oO][tT][xX]", "template/preview/", "__pycache__/", ".cache/",
];
const SLIDE_IMAGE = /^slide-(\d+)\.png$/i;
const SHA256 = /^[a-f0-9]{64}$/;
const DEFAULT_RETENTION = 5;
const SETTINGS_THEMES = new Set(["auto", "light", "dark"]);
const SETTINGS_LANGUAGES = new Set(["auto", "zh-CN", "en"]);
const SETTINGS_ASPECTS = new Set(["16:9", "4:3"]);
const DEFAULT_SETTINGS = Object.freeze({
  version: 1,
  theme: "auto",
  language: "auto",
  defaultAspect: "16:9",
  defaultProjectsDir: "",
  retentionCount: DEFAULT_RETENTION,
  verifyWidth: 1600,
});
const PATH_FIELDS = { deckPath: "deck", buildScript: "buildScript", previewDir: "previewDir" };
const REVIEW_FIELDS = ["approvedSlides", "activeSnapshotId", "previewStale", "retentionCount"];
const RELAY_FIELDS = ["stage", "handoffNote"];
const EDITABLE_ANNOTATION_FIELDS = [
  "slideNumber", "kind", "xIn", "yIn", "wIn", "hIn", "shapeIndex", "shapeName",
  "comment", "status", "resolutionNote",
];

function now() {
  return new Date().toISOString();
}

function missing(error) {
  return error.code === "ENOENT" || error.code === "ENOTDIR";
}

function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    if (fallback !== undefined && missing(error)) return fallback;
    throw error;
  }
}

function atomicReplace(path, writeTemp) {
  const tempPath = join(dirname(path), ".ppt-studio-" + randomUUID() + ".tmp");
  try {
    writeTemp(tempPath);
    renameSync(tempPath, path);
  } finally {
    rmSync(tempPath, { force: true });
  }
}

function writeJson(path, value) {
  atomicReplace(path, (temp) => writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", {
    encoding: "utf8",
    flag: "wx",
  }));
}

function copyAtomically(source, destination) {
  atomicReplace(destination, (temp) => copyFileSync(source, temp));
}

function writeIfMissing(path, text) {
  try {
    writeFileSync(path, text, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}

function entries(path) {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}

function projectPath(projectDir, path) {
  const absolute = resolve(projectDir, path);
  const local = relative(projectDir, absolute);
  if (isAbsolute(local) || local === ".." || local.startsWith(".." + sep)) return absolute;
  return local.split(sep).join("/") || ".";
}

function localPath(projectDir, path) {
  const local = projectPath(projectDir, path);
  if (isAbsolute(local) || local === ".") throw new Error("Expected a path inside the workspace: " + path);
  return local;
}

function workspaceFiles(projectDir) {
  return entries(projectDir).filter((entry) => entry.isFile() && WORKSPACE_FILE.test(entry.name));
}

function locateWorkspace(workspaceOrDir) {
  const path = resolve(workspaceOrDir);
  const info = statSync(path, { throwIfNoEntry: false });
  if (info?.isFile() && WORKSPACE_FILE.test(path)) return path;
  if (info?.isDirectory()) {
    const files = workspaceFiles(path);
    if (files.length === 1) return join(path, files[0].name);
    if (files.length > 1) throw new Error("Multiple *.pptstudio.json files in " + path + ". Select a workspace file.");
  }
  throw new Error("No *.pptstudio.json workspace found at " + path + ". Use 「新建工程」 to create one.");
}

function storedPath(projectDir, path) {
  if (typeof path !== "string" || !path || isAbsolute(path)) {
    throw new Error("Expected a relative workspace path: " + path);
  }
  return localPath(projectDir, path);
}

export function hydrateProject(workspaceFile, raw) {
  workspaceFile = resolve(workspaceFile);
  const projectDir = dirname(workspaceFile);
  if (raw?.schemaVersion !== 2 || !raw.paths || !raw.review || !raw.relay) {
    throw new Error("Invalid Workspace v2 file: " + workspaceFile);
  }
  const paths = Object.fromEntries(
    ["brief", "outline", "buildScript", "diagramsDir", "assetsDir", "deck", "previewDir", "annotations", "snapshotsDir"]
      .map((key) => [key, storedPath(projectDir, raw.paths[key])]),
  );
  const template = raw.template;
  const templatePath = template ? resolve(projectDir, storedPath(projectDir, template.file)) : "";
  if (template) storedPath(projectDir, template.mapFile);
  return {
    ...raw, paths, projectDir, workspaceFile, templatePath,
    deckPath: paths.deck, previewDir: paths.previewDir, buildScript: paths.buildScript,
    approvedSlides: raw.review.approvedSlides,
    activeSnapshotId: raw.review.activeSnapshotId,
    previewStale: raw.review.previewStale,
    handoffNote: raw.relay.handoffNote,
    stage: raw.relay.stage,
  };
}

function readWorkspace(workspaceOrDir) {
  const workspaceFile = locateWorkspace(workspaceOrDir);
  const raw = readJson(workspaceFile);
  return { raw, project: hydrateProject(workspaceFile, raw) };
}

function readProject(workspaceOrDir) {
  return readWorkspace(workspaceOrDir).project;
}

function readAnnotations(project) {
  return readJson(join(project.projectDir, project.paths.annotations), { version: 1, items: [] });
}

function writeAnnotations(project, annotations) {
  writeJson(join(project.projectDir, project.paths.annotations), annotations);
}

function snapshotRoot(project) {
  return join(project.projectDir, project.paths.snapshotsDir);
}

function readHistory(project) {
  const history = readJson(join(snapshotRoot(project), "history.json"), { version: 1, snapshots: [] });
  return { ...history, retentionCount: project.review.retentionCount };
}

function templateSource(projectDir, templatePath) {
  const source = resolve(projectDir, templatePath);
  if (!/\.(pptx|potx)$/i.test(source) || !statSync(source, { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Template must be an existing .pptx or .potx file: " + source);
  }
  return source;
}

function copyTemplate(projectDir, source) {
  const name = basename(source);
  const extension = extname(name);
  const file = "template/" + name;
  const destination = join(projectDir, file);
  const digest = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
  let sha256;
  if (samePath(source, destination)) {
    sha256 = digest(source);
  } else {
    atomicReplace(destination, (temp) => {
      copyFileSync(source, temp);
      sha256 = digest(temp);
    });
  }
  return {
    file, mapFile: `template/${basename(name, extension)}-${extension.slice(1).toLowerCase()}.template-map.json`,
    originPath: source, sha256, copiedAt: now(),
  };
}

function newProject(id, title, aspect, template, retentionCount = DEFAULT_RETENTION) {
  const timestamp = now();
  return {
    schemaVersion: 2, id, title, aspect, createdAt: timestamp, updatedAt: timestamp,
    paths: {
      brief: "brief.md", outline: "outline.md", buildScript: "src/build.py",
      diagramsDir: "src/diagrams", assetsDir: "assets", deck: `output/${id}.pptx`,
      previewDir: `output/preview/${id}-pptx`, annotations: ANNOTATIONS, snapshotsDir: SNAPSHOTS,
    },
    template,
    review: { approvedSlides: [], activeSnapshotId: null, previewStale: false, retentionCount },
    relay: { stage: "drafting", handoffNote: "" },
  };
}

function samePath(a, b) {
  if (!a || !b) return false;
  return relative(a, b) === "";
}

function readRegistry(dataDir) {
  const existing = readJson(getRegistryPath(dataDir), null);
  if (existing?.version === 2) return existing;
  return { version: 2, activeProjectDir: null, activeWorkspaceFile: null, projects: [] };
}

function saveRegistryEntry(dataDir, project, setActive = false) {
  const registry = readRegistry(dataDir);
  const { projectDir, workspaceFile, title, updatedAt } = project;
  registry.projects = [
    { projectDir, workspaceFile, title, updatedAt },
    ...registry.projects.filter((entry) => !samePath(workspaceFile, entry.workspaceFile)),
  ];
  if (setActive) {
    registry.activeProjectDir = projectDir;
    registry.activeWorkspaceFile = workspaceFile;
  }
  writeJson(getRegistryPath(dataDir), registry);
}

function applyFields(target, patch, fields) {
  for (const key of fields) {
    if (Object.hasOwn(patch, key) && patch[key] !== undefined) target[key] = patch[key];
  }
}

function writeGitIgnore(projectDir) {
  const path = join(projectDir, ".gitignore");
  let existing = "";
  try {
    existing = readFileSync(path, "utf8");
  } catch (error) {
    if (!missing(error)) throw error;
  }
  const lines = existing.trimEnd().split(/\r?\n/);
  if (lines.slice(-GIT_IGNORE.length).join("\n") === GIT_IGNORE.join("\n")) return;
  const prefix = existing && !existing.endsWith("\n") ? existing + "\n" : existing;
  atomicReplace(path, (temp) => writeFileSync(temp, prefix + GIT_IGNORE.join("\n") + "\n", "utf8"));
}

function git(projectDir, args, allowedStatuses = [0]) {
  // Git can inherit a different worktree or index from a process started inside a hook.
  const env = { ...process.env };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_PREFIX"]) {
    delete env[key];
  }
  const result = spawnSync("git", args, {
    cwd: projectDir,
    env,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error?.code === "ENOENT") return null;
  if (result.error) throw result.error;
  if (!allowedStatuses.includes(result.status)) {
    throw new Error("git " + args[0] + " failed in " + projectDir + ": " + (result.stderr.trim() || result.signal));
  }
  return result;
}

function hasLocalGit(projectDir) {
  return Boolean(statSync(join(projectDir, ".git"), { throwIfNoEntry: false }));
}

function gitHead(projectDir) {
  const result = git(projectDir, ["rev-parse", "--verify", "--quiet", "HEAD"], [0, 1]);
  return result?.status === 0 ? result.stdout.trim() : null;
}

function configureGitIdentity(projectDir) {
  for (const [key, value] of [["user.name", "PPT Studio"], ["user.email", "ppt-studio@localhost"]]) {
    const config = git(projectDir, ["config", "--get", key], [0, 1]);
    if (config && !config.stdout.trim()) git(projectDir, ["config", "--local", key, value]);
  }
}

function sourceScopes(files) {
  const names = files.split("\0");
  return TEXT_SOURCES.filter((scope) => names.some((name) => name === scope || name.startsWith(scope + "/")));
}

function commitSources(project, message, { initial = false } = {}) {
  const { projectDir, workspaceFile } = project;
  const scopes = [...TEXT_SOURCES, TEMPLATE_MAPS, project.paths.annotations];
  if (initial) scopes.push(".gitignore", basename(workspaceFile));
  const files = git(projectDir, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...scopes]);
  if (!files) return null;
  const presentPaths = [...new Set(files.stdout.split("\0").filter(Boolean))];
  if (presentPaths.length) git(projectDir, ["--literal-pathspecs", "add", "-A", "--", ...presentPaths]);
  const diff = git(projectDir, ["diff", "--cached", "--quiet", "--", ...scopes], [0, 1]);
  if (diff.status === 1) {
    const staged = git(projectDir, ["diff", "--cached", "--no-renames", "--name-only", "-z", "--", ...scopes]);
    configureGitIdentity(projectDir);
    // Keep any staged edits outside the project source paths in the user's index.
    git(projectDir, ["--literal-pathspecs", "commit", "--only", "-m", message, "--", ...staged.stdout.split("\0").filter(Boolean)]);
  }
  return gitHead(projectDir);
}

function starterBuild(workspaceFile, aspect) {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspect ?? "");
  const ratio = match ? Number(match[1]) / Number(match[2]) : 16 / 9;
  const width = Number.isFinite(ratio) && ratio > 0 ? 7.5 * ratio : 40 / 3;
  return [
    '"""Build the project presentation."""',
    "import importlib",
    "import json",
    "import os",
    "from pathlib import Path",
    "import re",
    "import sys",
    "from types import ModuleType",
    "",
    "from pptx import Presentation",
    "from pptx.util import Inches",
    "from ppt_package import load_template, temporary_output",
    "",
    "src_dir = Path(__file__).resolve().parent",
    "sys.dont_write_bytecode = True",
    "sys.path.insert(0, str(src_dir))",
    "importlib.invalidate_caches()",
    "root = src_dir.parent",
    `project = json.loads((root / ${JSON.stringify(basename(workspaceFile))}).read_text(encoding="utf-8-sig"))`,
    'deck = root / project["paths"]["deck"]',
    'template = project["template"]',
    'ctx = {"root": root, "project": project, "deck": deck, "template": template,',
    '       "assets_dir": root / project["paths"]["assetsDir"]}',
    "",
    "def slide_order(path):",
    '    match = re.match(r"s(\\d+)", path.stem, re.IGNORECASE)',
    '    return (int(match[1]) if match else float("inf"), path.name.lower(), path.name)',
    "",
    "",
    "deck.parent.mkdir(parents=True, exist_ok=True)",
    "staged_deck = temporary_output(deck)",
    "try:",
    "    if template:",
    '        # For selected pages: clone_template_slides(root / template["file"], [1, 2], staged_deck); presentation = Presentation(str(staged_deck))',
    '        presentation = load_template(root / template["file"])',
    "    else:",
    "        presentation = Presentation()",
    "        presentation.slide_width = Inches(" + width + ")",
    "        presentation.slide_height = Inches(7.5)",
    "",
    '    slides_dir = src_dir / "slides"',
    "    if slides_dir.is_dir():",
    '        slide_files = (path for path in slides_dir.iterdir() if path.is_file() and re.fullmatch(r"s.*\\.py", path.name, re.IGNORECASE))',
    "        for path in sorted(slide_files, key=slide_order):",
    '            module = ModuleType(f"_ppt_studio_slide_{path.stem}")',
    "            module.__file__ = str(path)",
    "            sys.modules[module.__name__] = module",
    '            exec(compile(path.read_bytes(), str(path), "exec"), module.__dict__)',
    "            module.build(presentation, ctx)",
    "    presentation.save(str(staged_deck))",
    "    os.replace(staged_deck, deck)",
    "finally:",
    "    staged_deck.unlink(missing_ok=True)",
    "",
  ].join("\n");
}

const STARTER_COVER = [
  '"""Add the title slide when the presentation starts empty."""',
  "from ppt_helpers import add_textbox",
  "",
  "",
  "def build(presentation, ctx):",
  "    if not presentation.slides:",
  "        slide = presentation.slides.add_slide(presentation.slide_layouts[-1])",
  '        add_textbox(slide, 0.5, 0.5, presentation.slide_width.inches - 1, 1, ctx["project"]["title"], size_pt=32)',
  "",
].join("\n");

function normalizeSettings(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_SETTINGS };
  const settings = { ...DEFAULT_SETTINGS };
  if (typeof raw.theme === "string" && SETTINGS_THEMES.has(raw.theme)) settings.theme = raw.theme;
  if (typeof raw.language === "string" && SETTINGS_LANGUAGES.has(raw.language)) settings.language = raw.language;
  if (typeof raw.defaultAspect === "string" && SETTINGS_ASPECTS.has(raw.defaultAspect)) settings.defaultAspect = raw.defaultAspect;
  if (typeof raw.defaultProjectsDir === "string") settings.defaultProjectsDir = raw.defaultProjectsDir.trim();
  if (Number.isSafeInteger(raw.retentionCount) && raw.retentionCount >= 1 && raw.retentionCount <= 50) {
    settings.retentionCount = raw.retentionCount;
  }
  if (Number.isSafeInteger(raw.verifyWidth) && raw.verifyWidth >= 640 && raw.verifyWidth <= 3840) {
    settings.verifyWidth = raw.verifyWidth;
  }
  return settings;
}

export function readSettings(dataDir) {
  let raw = null;
  try {
    raw = readJson(getSettingsPath(dataDir), null);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  return normalizeSettings(raw);
}

export function saveSettings(dataDir, patch = {}) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new TypeError("Settings patch must be an object");
  }
  const next = readSettings(dataDir);
  if (Object.hasOwn(patch, "theme") && patch.theme !== undefined) {
    if (typeof patch.theme !== "string" || !SETTINGS_THEMES.has(patch.theme)) {
      throw new RangeError("Invalid theme: " + patch.theme);
    }
    next.theme = patch.theme;
  }
  if (Object.hasOwn(patch, "language") && patch.language !== undefined) {
    if (typeof patch.language !== "string" || !SETTINGS_LANGUAGES.has(patch.language)) {
      throw new RangeError("Invalid language: " + patch.language);
    }
    next.language = patch.language;
  }
  if (Object.hasOwn(patch, "defaultAspect") && patch.defaultAspect !== undefined) {
    if (typeof patch.defaultAspect !== "string" || !SETTINGS_ASPECTS.has(patch.defaultAspect)) {
      throw new RangeError("Invalid defaultAspect: " + patch.defaultAspect);
    }
    next.defaultAspect = patch.defaultAspect;
  }
  if (Object.hasOwn(patch, "defaultProjectsDir") && patch.defaultProjectsDir !== undefined) {
    if (typeof patch.defaultProjectsDir !== "string") {
      throw new TypeError("defaultProjectsDir must be a string");
    }
    next.defaultProjectsDir = patch.defaultProjectsDir.trim();
  }
  if (Object.hasOwn(patch, "retentionCount") && patch.retentionCount !== undefined) {
    if (!Number.isSafeInteger(patch.retentionCount) || patch.retentionCount < 1 || patch.retentionCount > 50) {
      throw new RangeError("retentionCount must be an integer between 1 and 50");
    }
    next.retentionCount = patch.retentionCount;
  }
  if (Object.hasOwn(patch, "verifyWidth") && patch.verifyWidth !== undefined) {
    if (!Number.isSafeInteger(patch.verifyWidth) || patch.verifyWidth < 640 || patch.verifyWidth > 3840) {
      throw new RangeError("verifyWidth must be an integer between 640 and 3840");
    }
    next.verifyWidth = patch.verifyWidth;
  }
  next.version = 1;
  writeJson(getSettingsPath(dataDir), next);
  return next;
}

export function listProjects(dataDir) {
  const registry = readRegistry(dataDir);
  const projects = registry.projects.filter(({ workspaceFile }) =>
    statSync(workspaceFile, { throwIfNoEntry: false })?.isFile());
  const active = projects.find(({ workspaceFile }) => samePath(workspaceFile, registry.activeWorkspaceFile));
  return {
    activeProjectDir: active?.projectDir ?? null,
    activeWorkspaceFile: active?.workspaceFile ?? null,
    projects,
  };
}

export function openWorkspace(dataDir, workspaceOrDir, { setActive = true } = {}) {
  const project = readProject(workspaceOrDir);
  saveRegistryEntry(dataDir, project, setActive);
  return project;
}

export const registerProject = openWorkspace;

function safeSlug(text) {
  let slug = (text ?? "").toLowerCase().replace(/[^\p{Letter}\p{Number}]+/gu, "-").replace(/^-|-$/g, "") || "presentation";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(slug)) slug = "presentation-" + slug;
  return slug;
}

function localDateStamp(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function resolveDefaultProjectDir(defaultProjectsDir, title) {
  const baseDir = resolve(defaultProjectsDir);
  const baseName = `${localDateStamp()}-${safeSlug(title)}`;
  let candidate = join(baseDir, baseName);
  for (let suffix = 2; statSync(candidate, { throwIfNoEntry: false }) || lstatSync(candidate, { throwIfNoEntry: false }); suffix += 1) {
    candidate = join(baseDir, `${baseName}-${suffix}`);
  }
  return candidate;
}

export function initProject(dataDir, { projectDir, title, templatePath, aspect } = {}) {
  const userSettings = readSettings(dataDir);
  const effectiveAspect = aspect ?? userSettings.defaultAspect;
  const derivedDir = !(typeof projectDir === "string" && projectDir.trim());
  if (!derivedDir) {
    projectDir = resolve(projectDir);
  } else if (userSettings.defaultProjectsDir) {
    projectDir = resolveDefaultProjectDir(userSettings.defaultProjectsDir, title);
  } else {
    throw new Error("project_dir is required when defaultProjectsDir is not configured in Diapo settings.");
  }
  const existing = workspaceFiles(projectDir);
  if (existing.length > 1) locateWorkspace(projectDir);
  let project;
  if (existing.length === 1) {
    project = readProject(projectDir);
  } else {
    title = title?.trim() || (derivedDir ? "Presentation" : basename(projectDir)) || "Presentation";
    const id = safeSlug(title);
    const workspaceFile = join(projectDir, id + ".pptstudio.json");
    const source = templatePath ? templateSource(derivedDir ? process.cwd() : projectDir, templatePath) : null;
    for (const folder of ["src/slides", "src/diagrams", "assets", "output/preview", "template/preview", SNAPSHOTS + "/blobs", SNAPSHOTS + "/decks"]) {
      ensureDir(join(projectDir, folder));
    }
    const raw = newProject(id, title, effectiveAspect, source ? copyTemplate(projectDir, source) : null, userSettings.retentionCount);
    project = hydrateProject(workspaceFile, raw);
    writeIfMissing(join(projectDir, ANNOTATIONS), JSON.stringify({ version: 1, items: [] }, null, 2) + "\n");
    writeIfMissing(join(snapshotRoot(project), "history.json"), JSON.stringify(readHistory(project), null, 2) + "\n");
    writeIfMissing(join(projectDir, "brief.md"), "# Brief\n");
    writeIfMissing(
      join(projectDir, "outline.md"),
      [
        `# ${title} — 逐页大纲`,
        "",
        "| 页码 | 模板页 | 页面标题 | 核心观点 | 视觉 / 图表 / 公式 | Morph 锚点 (!!) |",
        "| :--- | :--- | :--- | :--- | :--- | :--- |",
        `| 01 | 封面 | ${title} | 副标题、汇报人、日期 | 沿用模板封面 | — |`,
        "",
      ].join("\n")
    );
    writeIfMissing(join(projectDir, "src", "build.py"), starterBuild(workspaceFile, effectiveAspect));
    writeIfMissing(join(projectDir, "src", "slides", "s01_cover.py"), STARTER_COVER);
    writeGitIgnore(projectDir);
    writeJson(workspaceFile, raw);
  }
  let gitCommit = null;
  if (hasLocalGit(projectDir) || git(projectDir, ["init"])) {
    const tracked = git(projectDir, ["ls-files", "--", basename(project.workspaceFile)]);
    gitCommit = tracked?.stdout.trim()
      ? gitHead(projectDir)
      : commitSources(project, "Initialize PPT Studio project", { initial: true });
  }
  saveRegistryEntry(dataDir, project, true);
  return { project, gitCommit };
}

export function loadProject(workspaceOrDir) {
  const project = readProject(workspaceOrDir);
  return {
    project,
    annotations: readAnnotations(project),
    history: readHistory(project),
  };
}

function saveWorkspace(workspaceFile, raw) {
  raw.updatedAt = now();
  const project = hydrateProject(workspaceFile, raw);
  writeJson(workspaceFile, raw);
  return project;
}

export function updateProject(dataDir, workspaceOrDir, patch) {
  const { raw, project: { projectDir, workspaceFile, templatePath } } = readWorkspace(workspaceOrDir);
  applyFields(raw, patch, ["title"]);
  applyFields(raw.review, patch, REVIEW_FIELDS);
  applyFields(raw.relay, patch, RELAY_FIELDS);
  for (const [field, key] of Object.entries(PATH_FIELDS)) {
    if (patch[field] !== undefined) raw.paths[key] = localPath(projectDir, patch[field]);
  }
  if (patch.templatePath !== undefined) {
    const source = patch.templatePath && resolve(projectDir, patch.templatePath);
    if (!source) raw.template = null;
    else if (!samePath(source, templatePath) && !samePath(source, raw.template?.originPath)) {
      raw.template = copyTemplate(projectDir, templateSource(projectDir, source));
    }
  }
  const project = saveWorkspace(workspaceFile, raw);
  saveRegistryEntry(dataDir, project);
  return project;
}

export function getProjectContext(dataDir, workspaceOrDir) {
  const settings = readSettings(dataDir);
  workspaceOrDir ??= listProjects(dataDir).activeWorkspaceFile;
  if (!workspaceOrDir) {
    return {
      project: null, openAnnotations: [], resolvedCount: 0, latestSnapshot: null,
      snapshotsCount: 0, recentCommits: [], previewSlides: [], settings,
    };
  }
  const { project, annotations, history } = loadProject(workspaceOrDir);
  return {
    project,
    openAnnotations: annotations.items.filter(({ status }) => status === "open"),
    resolvedCount: annotations.items.filter(({ status }) => status === "resolved").length,
    latestSnapshot: history.snapshots.at(-1) ?? null,
    snapshotsCount: history.snapshots.length,
    recentCommits: getRecentGitLog(project.projectDir),
    previewSlides: listPreviewSlides(project.workspaceFile),
    settings,
  };
}

function requireSlideNumber(slideNumber) {
  if (!Number.isSafeInteger(slideNumber) || slideNumber < 1) {
    throw new RangeError("Slide number must be a positive integer");
  }
}

export function upsertAnnotation(workspaceOrDir, input) {
  const project = readProject(workspaceOrDir);
  const annotations = readAnnotations(project);
  const index = input.id ? annotations.items.findIndex(({ id }) => id === input.id) : -1;
  const timestamp = now();
  const item = index < 0 ? {
    id: input.id ?? "ann-" + randomUUID(),
    slideNumber: 1,
    kind: "pin",
    xIn: 0,
    yIn: 0,
    wIn: 0,
    hIn: 0,
    shapeIndex: null,
    shapeName: null,
    comment: "",
    status: "open",
    resolutionNote: "",
    createdAt: timestamp,
    updatedAt: timestamp,
  } : { ...annotations.items[index], updatedAt: timestamp };
  applyFields(item, input, EDITABLE_ANNOTATION_FIELDS);
  requireSlideNumber(item.slideNumber);
  if (!["pin", "box", "shape"].includes(item.kind) || !["open", "resolved"].includes(item.status)) {
    throw new Error("Invalid annotation kind or status");
  }
  if (index < 0) annotations.items.push(item);
  else annotations.items[index] = item;
  writeAnnotations(project, annotations);
  return item;
}

export function deleteAnnotation(workspaceOrDir, annotationId) {
  const project = readProject(workspaceOrDir);
  const annotations = readAnnotations(project);
  const index = annotations.items.findIndex(({ id }) => id === annotationId);
  if (index < 0) return { deleted: false };
  annotations.items.splice(index, 1);
  writeAnnotations(project, annotations);
  return { deleted: true };
}

export function resolveAnnotations(workspaceOrDir, ids, resolutionNote = "") {
  const project = readProject(workspaceOrDir);
  const annotations = readAnnotations(project);
  const target = new Set(ids);
  const updated = annotations.items.filter(({ id }) => target.has(id));
  const timestamp = now();
  for (const item of updated) {
    Object.assign(item, { status: "resolved", resolutionNote, updatedAt: timestamp });
  }
  if (updated.length) writeAnnotations(project, annotations);
  return updated;
}

export function setSlideApproval(workspaceOrDir, slideNumber, approved) {
  requireSlideNumber(slideNumber);
  const { raw, project } = readWorkspace(workspaceOrDir);
  const approvals = new Set(project.approvedSlides);
  if (approved) approvals.add(slideNumber);
  else approvals.delete(slideNumber);
  raw.review.approvedSlides = [...approvals].sort((a, b) => a - b);
  return saveWorkspace(project.workspaceFile, raw).approvedSlides;
}

function previewManifest(previewDir) {
  const path = join(previewDir, ".agy-ppt-preview");
  try {
    const marker = statSync(path, { throwIfNoEntry: false });
    if (!marker?.isFile()) return null;
    const manifest = readJson(path);
    const files = manifest?.files;
    if (manifest?.version !== 2 || !files || typeof files !== "object" || Array.isArray(files)) return null;
    for (const [name, hash] of Object.entries(files)) {
      if (name !== "contact-sheet.jpg" && !SLIDE_IMAGE.test(name)) return null;
      if (typeof hash !== "string" || !SHA256.test(hash)) return null;
    }
    return { files, mtimeMs: marker.mtimeMs };
  } catch (error) {
    if (missing(error) || error instanceof SyntaxError) return null;
    throw error;
  }
}

function previewEntries(previewDir, onlySlide) {
  const manifest = previewManifest(previewDir);
  const slides = new Map();
  for (const entry of entries(previewDir)) {
    const match = entry.isFile() && SLIDE_IMAGE.exec(entry.name);
    if (!match) continue;
    const slideNumber = Number(match[1]);
    if (!Number.isSafeInteger(slideNumber) || slideNumber < 1) continue;
    if (onlySlide !== undefined && slideNumber !== onlySlide) continue;
    const cached = manifest?.files[entry.name];
    const previous = slides.get(slideNumber);
    if (previous) {
      if (previous.cached && !cached) continue;
      if (Boolean(previous.cached) === Boolean(cached) && previous.filename <= entry.name) continue;
    }
    slides.set(slideNumber, { slideNumber, filename: entry.name, cached });
  }
  return { manifest, slides: [...slides.values()].sort((a, b) => a.slideNumber - b.slideNumber) };
}

function previewImages(previewDir, onlySlide) {
  const { manifest, slides } = previewEntries(previewDir, onlySlide);
  return slides.flatMap((slide) => {
    const path = join(previewDir, slide.filename);
    const info = statSync(path, { throwIfNoEntry: false });
    if (!info?.isFile()) return [];
    const cached = slide.cached && info.mtimeMs <= manifest.mtimeMs;
    const sha256 = cached ? slide.cached : createHash("sha256").update(readFileSync(path)).digest("hex");
    return [{ slideNumber: slide.slideNumber, filename: slide.filename, sha256, exists: true }];
  });
}

function findSnapshot(project, snapshotId) {
  const history = readHistory(project);
  const snapshot = history.snapshots.find(({ id }) => id === snapshotId);
  if (!snapshot) throw new Error("Unknown snapshot: " + snapshotId);
  return { history, snapshot };
}

function saveHistory(project, history) {
  const root = ensureDir(snapshotRoot(project));
  let retained = 0;
  for (const snapshot of history.snapshots.toReversed()) {
    if (!snapshot.deckFile || snapshot.milestone) continue;
    retained += 1;
    if (retained > history.retentionCount) snapshot.deckFile = null;
  }
  // Publish the new references before deleting the files they used to point to.
  writeJson(join(root, "history.json"), history);
  for (const snapshot of history.snapshots) {
    if (snapshot.deckFile === null) rmSync(join(root, "decks", snapshot.id + ".pptx"), { force: true });
  }
}

export function createSnapshot(dataDir, workspaceOrDir, {
  note = "", milestone = false, deckPath, previewDir, retentionCount, allowStale = false,
} = {}) {
  const { project, history } = loadProject(workspaceOrDir);
  const { projectDir, workspaceFile } = project;
  if (project.previewStale === true && allowStale !== true) {
    throw new Error("The live preview is stale after a snapshot restore. Run full visual verification before creating a snapshot.");
  }
  history.retentionCount = retentionCount ?? history.retentionCount;
  if (!Number.isSafeInteger(history.retentionCount) || history.retentionCount < 0) {
    throw new RangeError("Snapshot retention count must be a nonnegative integer");
  }
  const previous = history.snapshots.at(-1);
  const next = previous ? Number(previous.id.slice("snap-".length)) + 1 : 1;
  const id = "snap-" + String(next).padStart(4, "0");
  const localDeck = localPath(projectDir, deckPath ?? project.deckPath);
  const localPreview = localPath(projectDir, previewDir ?? project.previewDir);
  const deck = join(projectDir, localDeck);
  const preview = join(projectDir, localPreview);
  const root = snapshotRoot(project);
  const blobs = ensureDir(join(root, "blobs"));
  const slides = {};
  for (const { slideNumber, filename } of previewEntries(preview).slides) {
    const bytes = readFileSync(join(preview, filename));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const blob = join(blobs, sha256 + ".png");
    if (!statSync(blob, { throwIfNoEntry: false })?.isFile()) {
      atomicReplace(blob, (temp) => writeFileSync(temp, bytes, { flag: "wx" }));
    }
    slides[slideNumber] = sha256;
  }
  const previousSlides = previous?.slides ?? {};
  const changedSlides = [...new Set([...Object.keys(previousSlides), ...Object.keys(slides)])]
    .filter((number) => slides[number] !== previousSlides[number])
    .map(Number).sort((a, b) => a - b);
  let deckFile = null;
  if (statSync(deck, { throwIfNoEntry: false })?.isFile()) {
    deckFile = id + ".pptx";
    copyAtomically(deck, join(ensureDir(join(root, "decks")), deckFile));
  }
  let gitCommit = null;
  if (hasLocalGit(projectDir)) {
    gitCommit = commitSources(project, note.trim() || "Snapshot " + id);
  } else if (git(projectDir, ["init"])) {
    writeGitIgnore(projectDir);
    gitCommit = commitSources(project, note.trim() || "Snapshot " + id, { initial: true });
  }
  const snapshot = {
    id, createdAt: now(), note, milestone, gitCommit,
    slideCount: Object.keys(slides).length, deckPath: localDeck, deckFile, slides, changedSlides,
  };
  history.snapshots.push(snapshot);
  saveHistory(project, history);
  updateProject(dataDir, workspaceFile, {
    activeSnapshotId: id,
    deckPath: localDeck,
    previewDir: localPreview,
    retentionCount: history.retentionCount,
  });
  return snapshot;
}

export function toggleMilestone(workspaceOrDir, snapshotId, milestone, note) {
  const project = readProject(workspaceOrDir);
  const { history, snapshot } = findSnapshot(project, snapshotId);
  snapshot.milestone = milestone;
  if (note !== undefined) snapshot.note = note;
  saveHistory(project, history);
  return snapshot;
}

function requireLocalSourceDir(projectRoot, path) {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return false;
  if (entry.isSymbolicLink() || isAbsolute(projectPath(projectRoot, realpathSync(path)))) {
    throw new Error("Invalid snapshot restore source directory: " + path);
  }
  return entry.isDirectory();
}

function hasLocalSlidesDir(projectRoot) {
  return requireLocalSourceDir(projectRoot, join(projectRoot, "src")) &&
    requireLocalSourceDir(projectRoot, join(projectRoot, "src", "slides"));
}

function removeUntrackedSlideModules(projectRoot) {
  if (!hasLocalSlidesDir(projectRoot)) return;
  const slidesDir = join(projectRoot, "src", "slides");
  const files = git(projectRoot, ["ls-files", "-z", "--others", "--exclude-standard", "--",
    ":(icase,glob)src/slides/s*.py"]);
  if (!files) return;
  for (const name of files.stdout.split("\0").filter(Boolean)) {
    const path = resolve(projectRoot, name);
    if (!samePath(dirname(path), slidesDir) || !/^s.*\.py$/i.test(basename(path))) continue;
    if (!hasLocalSlidesDir(projectRoot)) return;
    if (lstatSync(path, { throwIfNoEntry: false })?.isFile()) unlinkSync(path);
  }
}

export function restoreSnapshot(dataDir, workspaceOrDir, snapshotId, { forceTarget = false } = {}) {
  const project = readProject(workspaceOrDir);
  const { projectDir, workspaceFile } = project;
  const { snapshot } = findSnapshot(project, snapshotId);
  const { gitCommit } = snapshot;
  const sourceRoot = gitCommit && hasLocalGit(projectDir) ? realpathSync(projectDir) : null;
  if (sourceRoot) hasLocalSlidesDir(sourceRoot);
  const root = snapshotRoot(project);
  const source = snapshot.deckFile && join(root, "decks", snapshot.deckFile);
  const restoredDeck = Boolean(source && statSync(source, { throwIfNoEntry: false })?.isFile());
  const destination = resolve(projectDir, project.deckPath);
  if (snapshot.deckPath && !forceTarget) {
    const savedTarget = resolve(projectDir, snapshot.deckPath);
    if (!samePath(savedTarget, destination)) {
      throw new Error(`DECK_TARGET_MISMATCH: snapshot deck path ${savedTarget} differs from current project deck path ${destination}`);
    }
  }
  if (restoredDeck) {
    const protectedRoots = [root, join(projectDir, ".ppt-studio"), join(projectDir, "template")];
    if (!/\.pptx$/i.test(destination) || protectedRoots.some((folder) => !isAbsolute(projectPath(folder, destination)))) {
      throw new Error("Invalid snapshot restore destination: " + destination);
    }
    const parent = realpathSync(ensureDir(dirname(destination)));
    if (isAbsolute(projectPath(realpathSync(projectDir), parent)) ||
        protectedRoots.some((folder) => !isAbsolute(projectPath(realpathSync(folder), parent)))) {
      throw new Error("Invalid snapshot restore destination: " + destination);
    }
    copyAtomically(source, join(parent, basename(destination)));
  }
  let restoredSources = false;
  // Keep the preview stale even if a scoped checkout fails after replacing the deck.
  updateProject(dataDir, workspaceFile, { previewStale: true });
  if (sourceRoot) {
    const tracked = git(projectDir, ["ls-files", "-z", "--", ...TEXT_SOURCES]);
    if (tracked) {
      const tree = git(projectDir, ["ls-tree", "-rz", "--name-only", gitCommit, "--", ...TEXT_SOURCES]);
      const paths = sourceScopes(tracked.stdout + tree.stdout);
      if (paths.length) {
        hasLocalSlidesDir(sourceRoot);
        restoredSources = Boolean(git(projectDir, ["checkout", "--no-overlay", gitCommit, "--", ...paths]));
      }
      // New slide modules would otherwise still be discovered after restoring older sources.
      removeUntrackedSlideModules(sourceRoot);
    }
  }
  updateProject(dataDir, workspaceFile, { activeSnapshotId: snapshotId });
  return { restoredDeck, restoredSources, gitCommit, snapshot, previewStale: true };
}

export function listPreviewSlides(workspaceOrDir, snapshotId) {
  const project = readProject(workspaceOrDir);
  if (snapshotId == null) {
    return previewImages(join(project.projectDir, project.previewDir));
  }
  const { snapshot } = findSnapshot(project, snapshotId);
  const blobs = join(snapshotRoot(project), "blobs");
  return Object.entries(snapshot.slides).map(([number, sha256]) => {
    const filename = sha256 + ".png";
    return {
      slideNumber: Number(number), filename, sha256,
      exists: Boolean(statSync(join(blobs, filename), { throwIfNoEntry: false })?.isFile()),
    };
  }).sort((a, b) => a.slideNumber - b.slideNumber);
}

export function readSlideImageDataUrl(workspaceOrDir, { slideNumber, snapshotId = null }) {
  requireSlideNumber(slideNumber);
  const project = readProject(workspaceOrDir);
  const mimeType = "image/png";
  let dir;
  let image;
  if (snapshotId === null) {
    dir = join(project.projectDir, project.previewDir);
    [image] = previewImages(dir, slideNumber);
  } else {
    dir = join(snapshotRoot(project), "blobs");
    const { snapshot } = findSnapshot(project, snapshotId);
    const sha256 = snapshot.slides[slideNumber];
    if (sha256) image = { filename: sha256 + ".png", sha256 };
  }
  let dataUrl = null;
  if (image) {
    try {
      dataUrl = "data:" + mimeType + ";base64," + readFileSync(join(dir, image.filename)).toString("base64");
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
  return { slideNumber, snapshotId, dataUrl, mimeType, sha256: image?.sha256 ?? null };
}

export function getRecentGitLog(projectDir, limit = 8) {
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError("Git log limit must be a nonnegative integer");
  if (!limit || !hasLocalGit(projectDir) || !gitHead(projectDir)) return [];
  const log = git(projectDir, ["log", "-n", String(limit), "--encoding=UTF-8", "--format=%H%x00%aI%x00%s"]);
  return log.stdout.trimEnd().split("\n").map((line) => {
    const [hash, date, message] = line.replace(/\r$/, "").split("\0");
    return { hash, date, message };
  });
}
