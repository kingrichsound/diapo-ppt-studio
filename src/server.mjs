#!/usr/bin/env node
import { lstat, readFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as engineRunner from "./engine-runner.mjs";
import { resolveDataDir, UI_DIST_PATH } from "./paths.mjs";
import * as projectStore from "./project-store.mjs";

const UI_URI = "ui://ppt-studio/app.html";
const UI_MIME = "text/html;profile=mcp-app";
const UI_RESOURCE_META = { ui: { prefersBorder: false } };
const APP_ONLY = { ui: { visibility: ["app"] } };
const ENTRYPOINT_LIMIT = 200_000;
const MODEL_RESULT_LIMIT = 890_000;
const LOG_LIMIT = 64_000;
const pathArg = z.string().min(1);
const workspaceInputs = { workspace_file: pathArg.optional(), project_dir: pathArg.optional() };
const aspectArg = z.enum(["16:9", "4:3"]).optional();
const slideNumber = z.number().int().positive().safe();
const slideNumbers = z.array(slideNumber).nonempty();
const slidesArg = z.union([
  z.string().regex(/^\s*0*[1-9]\d*(?:\s*-\s*0*[1-9]\d*)?(?:\s*,\s*0*[1-9]\d*(?:\s*-\s*0*[1-9]\d*)?)*\s*$/),
  slideNumbers,
]).describe("Slide numbers or a selection such as 3,8-10");
const pagesArg = z.union([
  z.string().regex(/^\s*0*[1-9]\d*(?:\s*,\s*0*[1-9]\d*)*\s*$/),
  slideNumbers,
]).describe("Ordered 1-based template pages. Repeated pages are allowed.");
const comTimeout = z.number().finite().positive().optional().describe("PowerPoint timeout in seconds");
const snapshotInputs = { note: z.string().optional(), milestone: z.boolean().optional() };
const verificationInputs = {
  slides: slidesArg.optional(),
  width: z.number().int().min(64).max(4096).optional(),
  create_snapshot: z.boolean().optional(),
  snapshot_note: z.string().optional(),
};
const finiteNumber = z.number().finite();
const annotationInput = z.object({
  id: pathArg.optional(),
  slideNumber,
  kind: z.enum(["pin", "box", "shape"]),
  xIn: finiteNumber,
  yIn: finiteNumber,
  wIn: finiteNumber.nonnegative().optional(),
  hIn: finiteNumber.nonnegative().optional(),
  shapeIndex: z.number().int().nonnegative().safe().nullish(),
  shapeName: z.string().nullish(),
  comment: z.string(),
  status: z.enum(["open", "resolved"]).optional(),
}).strict();
const shapeOutput = z.object({
  index: z.number().int().nonnegative(),
  name: z.string(),
  type: z.string(),
  isAnchor: z.boolean(),
  leftIn: finiteNumber.nullable(),
  topIn: finiteNumber.nullable(),
  widthIn: finiteNumber.nullable(),
  heightIn: finiteNumber.nullable(),
  text: z.string().optional(),
  fontSizePt: finiteNumber.optional(),
  align: z.string().optional(),
});

function jsonResult(structuredContent) {
  return {
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

function summarizeLog(log, limit = LOG_LIMIT) {
  const bytes = Buffer.from(log, "utf8");
  if (bytes.length <= limit) return log;
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const half = Math.floor(limit / 2) - 24;
  const head = decoder.decode(bytes.subarray(0, half), { stream: true });
  let tail = bytes.length - half;
  while ((bytes[tail] & 0xc0) === 0x80) tail++;
  return `${head}\n… output truncated …\n${bytes.subarray(tail).toString("utf8")}`;
}

function modelResult(output) {
  const summary = { ...output };
  for (const log of ["stdout", "stderr"]) {
    if (typeof summary[log] === "string") summary[log] = summarizeLog(summary[log]);
  }
  const result = jsonResult(summary);
  if (Buffer.byteLength(JSON.stringify(result), "utf8") < MODEL_RESULT_LIMIT) return result;
  return jsonResult({ truncated: true, summary: summarizeLog(result.content[0].text, 64_000) });
}

function appendOption(args, flag, value) {
  if (value !== undefined) args.push(flag, String(value));
}

function engineOptions(cwd, timeoutSeconds) {
  const options = cwd ? { cwd } : {};
  if (timeoutSeconds !== undefined) {
    options.timeoutMs = Math.min(2_147_483_647, Math.max(240_000, Math.ceil(timeoutSeconds * 1000) + 60_000));
  }
  return options;
}

function previewName(deckPath) {
  const extension = extname(deckPath);
  return `${basename(deckPath, extension)}-${extension.slice(1).toLowerCase()}`;
}

async function pathInfo(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function isUnmanagedPreview(path) {
  const directory = await pathInfo(path);
  if (!directory) return false;
  if (!directory.isDirectory()) return true;
  const marker = resolve(path, ".agy-ppt-preview");
  const info = await pathInfo(marker);
  if (!info?.isFile() || info.nlink !== 1) return true;
  try {
    const manifest = JSON.parse(await readFile(marker, "utf8"));
    const files = manifest?.files;
    return manifest?.version !== 2 || !files || typeof files !== "object" || Array.isArray(files) ||
      Object.entries(files).some(([name, hash]) =>
        !/^(?:slide-[0-9]+\.png|contact-sheet\.jpg)$/.test(name) ||
        typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash));
  } catch (error) {
    if (error instanceof SyntaxError || error.code === "ENOENT") return true;
    throw error;
  }
}

function projectPath(projectDir, path) {
  const fromProject = relative(projectDir, path);
  if (!fromProject || isAbsolute(fromProject) || fromProject === ".." || fromProject.startsWith(`..${sep}`)) {
    throw new Error("Expected a path inside the workspace: " + path);
  }
  return fromProject.split(sep).join("/");
}

function resolveTemplate(project, templatePath) {
  const explicit = templatePath && resolve(project?.projectDir ?? process.cwd(), templatePath);
  const origin = project?.template?.originPath;
  const path = !explicit || (origin && relative(origin, explicit) === "") ? project?.templatePath : explicit;
  if (!path) throw new Error("Provide template_path or choose a workspace with a bound template.");
  return path;
}

function newestSnapshots(history) {
  return [...history.snapshots].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id, undefined, { numeric: true }));
}

function emptyProjectState(registry, settings) {
  return {
    activeProjectDir: registry.activeProjectDir,
    activeWorkspaceFile: registry.activeWorkspaceFile,
    projects: registry.projects,
    project: null,
    annotations: [],
    snapshots: [],
    selectedSnapshotId: null,
    slides: [],
    recentCommits: [],
    settings,
  };
}

function entrypointResult(state, focusSlideNumber) {
  const focus = focusSlideNumber === undefined ? {} : { focusSlideNumber };
  const makeResult = (text, structuredContent) => ({
    content: [{ type: "text", text }],
    structuredContent: { ...structuredContent, ...focus },
  });
  const fits = (result) => Buffer.byteLength(JSON.stringify(result), "utf8") < ENTRYPOINT_LIMIT;
  const full = makeResult("Opened Diapo PPT Studio.", state);
  if (fits(full)) return full;

  const text = "Opened Diapo PPT Studio. Load the full state with ui_get_project_state.";
  const initial = emptyProjectState({
    activeProjectDir: state.activeProjectDir, activeWorkspaceFile: state.activeWorkspaceFile, projects: [],
  }, state.settings);
  const compact = makeResult(text, { ...initial, project: state.project });
  if (fits(compact)) return compact;
  const registryOnly = makeResult(text, initial);
  if (fits(registryOnly)) return registryOnly;
  return makeResult(text, { ...initial, activeProjectDir: null, activeWorkspaceFile: null });
}

export function createStudioServer({
  dataDir = resolveDataDir(),
  store = projectStore,
  runner = engineRunner,
} = {}) {
  dataDir = resolve(dataDir);
  const server = new McpServer({ name: "ppt-studio", version: "0.1.0" });
  const pendingRevisions = new Map();

  async function withProjectRevision(projectDir, run) {
    const absolute = resolve(projectDir);
    const key = process.platform === "win32" ? absolute.toLowerCase() : absolute;
    const previous = pendingRevisions.get(key);
    const current = previous ? previous.then(run, run) : Promise.resolve().then(run);
    pendingRevisions.set(key, current);
    try {
      return await current;
    } finally {
      if (pendingRevisions.get(key) === current) pendingRevisions.delete(key);
    }
  }

  server.registerResource("Diapo PPT Studio", UI_URI, { mimeType: UI_MIME, _meta: UI_RESOURCE_META }, async (uri) => ({
    contents: [{
      uri: uri.href,
      mimeType: UI_MIME,
      _meta: UI_RESOURCE_META,
      text: await readFile(process.env.AGY_PPT_UI_HTML || UI_DIST_PATH, "utf8"),
    }],
  }));

  function tool(name, description, input, handler) {
    const isApp = name.startsWith("ui_");
    const _meta = isApp ? APP_ONLY : undefined;
    server.registerTool(name, { description, inputSchema: z.object(input).strict(), _meta },
      async (args) => {
        if (isApp) return jsonResult(await handler(args));
        try {
          return modelResult(await handler(args));
        } catch (error) {
          return {
            isError: true,
            content: [{ type: "text", text: summarizeLog(error?.message ?? String(error)) }],
          };
        }
      });
  }

  async function getProjectState({ workspace_file, project_dir, snapshot_id }) {
    const [registry, settings] = await Promise.all([
      store.listProjects(dataDir),
      store.readSettings(dataDir),
    ]);
    const workspace = workspace_file ?? project_dir ?? registry.activeWorkspaceFile;
    if (!workspace) {
      if (snapshot_id) throw new Error("Select a project before requesting a snapshot.");
      return emptyProjectState(registry, settings);
    }
    const { project, annotations, history } = await store.loadProject(workspace);
    const snapshots = newestSnapshots(history);
    const selected = snapshot_id && snapshots.find((snapshot) => snapshot.id === snapshot_id);
    if (snapshot_id && !selected) throw new Error(`Snapshot not found: ${snapshot_id}`);
    const [previews, recentCommits] = await Promise.all([
      store.listPreviewSlides(project.workspaceFile, snapshot_id),
      store.getRecentGitLog(project.projectDir),
    ]);
    const approvedSlides = new Set(project.approvedSlides);
    const openCounts = new Map();
    for (const annotation of annotations.items) {
      if (annotation.status === "open") {
        openCounts.set(annotation.slideNumber, (openCounts.get(annotation.slideNumber) ?? 0) + 1);
      }
    }
    const changedSlides = new Set(selected ? selected.changedSlides : []);
    const latestHashes = snapshots[0]?.slides;
    const slides = previews.toSorted((a, b) => a.slideNumber - b.slideNumber).map(({ slideNumber, sha256 }) => ({
      slideNumber,
      sha256,
      approved: approvedSlides.has(slideNumber),
      openAnnotationCount: openCounts.get(slideNumber) ?? 0,
      changedFromPrev: selected
        ? changedSlides.has(slideNumber)
        : Boolean(latestHashes && (latestHashes[slideNumber] ?? null) !== sha256),
    }));
    return {
      activeProjectDir: registry.activeProjectDir,
      activeWorkspaceFile: registry.activeWorkspaceFile,
      projects: registry.projects,
      project,
      annotations: annotations.items,
      snapshots,
      selectedSnapshotId: snapshot_id ?? null,
      slides,
      recentCommits,
      settings,
    };
  }

  async function verifyDeck(input, project) {
    const {
      deck_path, out_dir, width, slides, com_timeout, create_snapshot, snapshot_note,
    } = input;
    const projectDir = project?.projectDir;
    const cwd = projectDir ?? process.cwd();
    const deckPath = resolve(cwd, deck_path ?? project.deckPath);
    const localDeck = project && projectPath(projectDir, deckPath);
    const name = previewName(deckPath);
    const configuredPreview = project?.previewDir && resolve(cwd, project.previewDir);
    const matchesProjectDeck = project && relative(deckPath, resolve(cwd, project.deckPath)) === "";
    const defaultOut = matchesProjectDeck && configuredPreview && basename(configuredPreview) === name
      ? dirname(configuredPreview)
      : resolve(dirname(deckPath), "preview");
    let outDir = out_dir ? resolve(cwd, out_dir) : defaultOut;
    let previewDir = resolve(outDir, name);
    const legacyConfigured = !out_dir && matchesProjectDeck && configuredPreview &&
      relative(previewDir, configuredPreview) !== "" && await isUnmanagedPreview(configuredPreview);
    if (legacyConfigured || await isUnmanagedPreview(previewDir)) {
      if (slides) throw new Error("The existing preview directory is unmanaged or uses an older format. Run full verification before verifying individual slides.");
      const baseDir = dirname(deckPath);
      outDir = resolve(baseDir, "preview-studio");
      for (let suffix = 2; await pathInfo(outDir); suffix++) {
        outDir = resolve(baseDir, `preview-studio-${suffix}`);
      }
      previewDir = resolve(outDir, name);
    }
    if (slides && project?.previewStale) {
      throw new Error("The live preview is stale after a snapshot restore. Run full verification before verifying individual slides.");
    }
    const localPreview = project && projectPath(projectDir, previewDir);
    let effectiveWidth = width;
    if (effectiveWidth === undefined) {
      const { verifyWidth } = await store.readSettings(dataDir);
      if (verifyWidth !== 1600) effectiveWidth = verifyWidth;
    }
    const args = [deckPath, "--out", outDir];
    appendOption(args, "--width", effectiveWidth);
    appendOption(args, "--slides", slides);
    appendOption(args, "--com-timeout", com_timeout);
    const options = { ...engineOptions(cwd, com_timeout), returnFailure: true };
    const { ok, stdout, stderr } = await runner.runEnginePython(dataDir, "verify-deck.py", args, options);
    const opcValid = /^\[OK\] OPC valid:/m.test(stdout);
    const visualVerified = ok && opcValid && /^\[OK\] PowerPoint Open2007 \(OpenAndRepair=False\):/m.test(stdout);
    const previewPublished = visualVerified && /^\[OK\] Preview: /m.test(stdout);
    const result = {
      ok, opcValid, visualVerified, previewPublished,
      stdout: !ok && stderr ? [stdout, stderr].filter(Boolean).join("\n") : stdout,
      slides: [],
    };
    if (previewPublished) result.previewDir = previewDir;
    if (!previewPublished || !projectDir) return result;

    if (!matchesProjectDeck || previewDir !== configuredPreview || project.previewStale !== false) {
      await store.updateProject(dataDir, project.workspaceFile, {
        deckPath: localDeck,
        previewDir: localPreview,
        previewStale: false,
      });
    }
    result.slides = await store.listPreviewSlides(project.workspaceFile);
    if (create_snapshot) {
      result.snapshot = await store.createSnapshot(dataDir, project.workspaceFile, { note: snapshot_note, deckPath, previewDir });
    }
    return result;
  }

  async function verifyProjectDeck(input, workspace) {
    if (!workspace) return verifyDeck(input, null);
    const { project } = await store.loadProject(workspace);
    // A restore must not race with an export from the prior deck or its automatic snapshot.
    return withProjectRevision(project.projectDir, async () =>
      verifyDeck(input, (await store.loadProject(project.workspaceFile)).project));
  }

  server.registerTool("ppt_open_studio", {
    description: "Open the Diapo PPT Studio side pane for a project and optionally focus a slide.",
    inputSchema: z.object({ ...workspaceInputs, slide_number: slideNumber.optional() }).strict(),
    _meta: {
      ui: { resourceUri: UI_URI },
      "com.google.antigravity/ui": {
        entrypoints: [
          { type: "aux_pane", title: "Diapo PPT Studio" },
          { type: "global", title: "Diapo PPT Studio" },
        ],
      },
    },
  }, async ({ slide_number, ...workspace } = {}) => entrypointResult(await getProjectState(workspace), slide_number));

  tool("ppt_doctor", "Check the Python, browser, PowerPoint, and Git dependencies.", {
    auto_setup: z.boolean().optional(),
  }, ({ auto_setup }) => runner.runDoctor(dataDir, { autoSetup: auto_setup }));

  const createCommonInputs = { template_path: pathArg.optional(), aspect: aspectArg };
  const createProject = ({ project_dir, title, template_path, aspect }) =>
    store.initProject(dataDir, { projectDir: project_dir, title, templatePath: template_path, aspect });
  tool(
    "ppt_project_init",
    "Create a Diapo PPT Studio workspace and make it active. Omit project_dir when defaultProjectsDir is configured in user settings; aspect defaults to settings.defaultAspect.",
    { project_dir: pathArg.optional(), ...createCommonInputs, title: pathArg.optional() },
    createProject,
  );

  tool(
    "ppt_project_context",
    "Read the active or specified workspace, annotations, revision context, and persistent user settings (defaultProjectsDir, defaultAspect, verifyWidth, etc.).",
    workspaceInputs,
    ({ workspace_file, project_dir }) => store.getProjectContext(dataDir, workspace_file ?? project_dir),
  );

  tool("ppt_inspect_template", "Write a template map and optionally render its preview.", {
    template_path: pathArg.optional(), project_dir: pathArg.optional(),
    no_preview: z.boolean().optional(), com_timeout: comTimeout,
  }, async ({ template_path, project_dir, no_preview, com_timeout }) => {
    const project = project_dir ? (await store.loadProject(project_dir)).project : null;
    const args = [resolveTemplate(project, template_path)];
    if (no_preview) args.push("--no-preview");
    appendOption(args, "--com-timeout", com_timeout);
    return runner.runEnginePython(dataDir, "inspect-template.py", args, engineOptions(project?.projectDir, com_timeout));
  });

  tool("ppt_clone_template", "Clone selected template pages with an optional placeholder-fill JSON file.", {
    template_path: pathArg.optional(), pages: pagesArg, out_path: pathArg,
    fill_json: pathArg.optional().describe("Path to a UTF-8 JSON file"),
    project_dir: pathArg.optional(),
  }, async ({ template_path, pages, out_path, fill_json, project_dir }) => {
    const project = project_dir ? (await store.loadProject(project_dir)).project : null;
    const cwd = project?.projectDir ?? process.cwd();
    const templatePath = resolveTemplate(project, template_path);
    const deckPath = resolve(cwd, out_path);
    const patch = project && { templatePath, deckPath: projectPath(cwd, deckPath) };
    if (project && relative(deckPath, resolve(cwd, project.deckPath)) !== "") {
      patch.previewDir = projectPath(cwd, resolve(dirname(deckPath), "preview", previewName(deckPath)));
    }
    const args = [templatePath, "--pages", String(pages), "-o", deckPath];
    if (fill_json) args.push("--fill", resolve(cwd, fill_json));
    const result = await runner.runEnginePython(dataDir, "clone-from-template.py", args, { cwd });
    if (result.ok && project) await store.updateProject(dataDir, project.workspaceFile, patch);
    return result;
  });

  tool("ppt_render_graphic", "Render an HTML graphic to PNG.", {
    input_html: pathArg, out_png: pathArg, root: pathArg.optional(),
    width: z.number().int().min(64).max(7680).optional(),
    height: z.number().int().min(64).max(4320).optional(),
    scale: z.number().min(1).max(4).optional(),
    transparent: z.boolean().optional(),
  }, ({ input_html, out_png, ...options }) =>
    runner.runRenderGraphic(dataDir, { input: input_html, out: out_png, ...options }));

  tool("ppt_add_morph", "Add Morph transitions to a PowerPoint deck.", {
    input_pptx: pathArg, out_pptx: pathArg.optional(), in_place: z.boolean().optional(),
    duration: z.number().int().min(100).max(10_000).optional(),
    option: z.enum(["byObject", "byWord", "byChar"]).optional(),
    slides: slidesArg.optional(), anchored_only: z.boolean().optional(), dedupe_names: z.boolean().optional(),
  }, ({ input_pptx, out_pptx, in_place, duration, option, slides, anchored_only, dedupe_names }) => {
    if (out_pptx && in_place) throw new Error("Choose either out_pptx or in_place.");
    const args = [resolve(input_pptx)];
    if (out_pptx) args.push("-o", resolve(out_pptx));
    if (in_place) args.push("--in-place");
    appendOption(args, "--duration", duration);
    appendOption(args, "--option", option);
    appendOption(args, "--slides", slides);
    if (anchored_only) args.push("--anchored-only");
    if (dedupe_names) args.push("--dedupe-names");
    return runner.runEnginePython(dataDir, "add-morph.py", args);
  });

  tool("ppt_run_build", "Run the project build script in its project directory.", {
    project_dir: pathArg, script_path: pathArg.optional(),
  }, async ({ project_dir, script_path }) => {
    const { project } = await store.loadProject(project_dir);
    return runner.runUserPython(dataDir, resolve(project.projectDir, script_path ?? project.buildScript), [], {
      cwd: project.projectDir,
    });
  });

  tool("ppt_verify_deck", "Verify a PowerPoint deck, publish previews, and optionally snapshot a project. Omit width to use settings.verifyWidth.", {
    deck_path: pathArg, project_dir: pathArg.optional(), out_dir: pathArg.optional(),
    com_timeout: comTimeout, ...verificationInputs,
  }, async (input) => {
    let projectDir = input.project_dir;
    if (!projectDir && input.create_snapshot) {
      ({ activeWorkspaceFile: projectDir } = await store.listProjects(dataDir));
      if (!projectDir) throw new Error("Select a project before creating a verification snapshot.");
    }
    return verifyProjectDeck(input, projectDir);
  });

  tool("ppt_snapshot_create", "Save a snapshot of the project sources, deck, and previews.", {
    project_dir: pathArg, ...snapshotInputs,
  }, ({ project_dir, ...options }) => withProjectRevision(project_dir, async () => ({
    snapshot: await store.createSnapshot(dataDir, project_dir, options),
  })));

  const snapshotIdInputs = { project_dir: pathArg, snapshot_id: pathArg };
  const restoreInputs = { ...snapshotIdInputs, force_target: z.boolean().optional() };
  const restore = ({ project_dir, snapshot_id, force_target }) =>
    withProjectRevision(project_dir, () => store.restoreSnapshot(dataDir, project_dir, snapshot_id, { forceTarget: force_target }));
  tool("ppt_snapshot_restore", "Restore the project sources and deck from a snapshot.", restoreInputs, restore);

  tool("ppt_annotation_resolve", "Resolve review annotations and optionally update the project handoff note.", {
    project_dir: pathArg, annotation_ids: z.array(pathArg).nonempty(),
    resolution_note: z.string().optional(), handoff_note: z.string().optional(),
  }, async ({ project_dir, annotation_ids, resolution_note, handoff_note }) => {
    const resolvedAnnotations = await store.resolveAnnotations(project_dir, annotation_ids, resolution_note);
    if (handoff_note !== undefined) await store.updateProject(dataDir, project_dir, { handoffNote: handoff_note });
    return { resolvedAnnotations };
  });

  tool("ui_list_projects", "List registered PPT Studio projects.", {}, () => store.listProjects(dataDir));
  tool("ui_open_workspace", "Open an existing PPT Studio workspace and make it active.", {
    workspace_file: pathArg,
  }, async ({ workspace_file }) => {
    const project = await store.openWorkspace(dataDir, workspace_file);
    return getProjectState({ workspace_file: project.workspaceFile });
  });
  tool("ui_create_project", "Create a PPT Studio workspace and make it active.", {
    project_dir: pathArg, ...createCommonInputs, title: z.string().trim().min(1),
  }, async (input) => {
    const { project } = await createProject(input);
    return getProjectState({ workspace_file: project.workspaceFile });
  });
  tool("ui_pick_path", "Select a workspace, folder, PowerPoint template, or presentation in the native Windows dialog.", {
    mode: z.enum(["workspace", "folder", "template", "pptx"]), initial_dir: pathArg.optional(), title: pathArg.optional(),
  }, ({ mode, initial_dir, title }) => runner.pickNativePath(dataDir, { mode, initialDir: initial_dir, title }));
  tool("ui_get_project_state", "Read the project, annotations, snapshots, and slide preview metadata.", {
    ...workspaceInputs, snapshot_id: pathArg.optional(),
  }, getProjectState);

  tool("ui_get_slide_image", "Read one live or snapshot slide preview as a data URL.", {
    project_dir: pathArg, slide_number: slideNumber, snapshot_id: pathArg.optional(),
  }, async ({ project_dir, slide_number, snapshot_id }) => {
    const { slideNumber, snapshotId, dataUrl, sha256 } = await store.readSlideImageDataUrl(project_dir, {
      slideNumber: slide_number, snapshotId: snapshot_id,
    });
    return { slideNumber, snapshotId, dataUrl, sha256 };
  });

  tool("ui_get_slide_shapes", "Read editable shape geometry for one slide in the current deck.", {
    project_dir: pathArg, slide_number: slideNumber,
  }, async ({ project_dir, slide_number }) => {
    const { project } = await store.loadProject(project_dir);
    const deckPath = resolve(project.projectDir, project.deckPath);
    const { widthIn, heightIn, slides } = await runner.inspectDeckShapes(dataDir, deckPath, slide_number);
    const slide = slides.find(({ slideNumber }) => slideNumber === slide_number);
    if (!slide) throw new Error(`Slide not found: ${slide_number}`);
    return { widthIn, heightIn, slideNumber: slide_number, shapes: z.array(shapeOutput).parse(slide.shapes) };
  });

  tool("ui_save_annotation", "Create or update a slide annotation.", {
    project_dir: pathArg, annotation: annotationInput,
  }, async ({ project_dir, annotation }) => {
    const saved = await store.upsertAnnotation(project_dir, annotation);
    return { annotation: saved, annotations: (await store.loadProject(project_dir)).annotations.items };
  });

  tool("ui_delete_annotation", "Delete a slide annotation.", {
    project_dir: pathArg, annotation_id: pathArg,
  }, async ({ project_dir, annotation_id }) => {
    const { deleted } = await store.deleteAnnotation(project_dir, annotation_id);
    return { deleted, annotations: (await store.loadProject(project_dir)).annotations.items };
  });

  tool("ui_set_slide_approval", "Update a slide's approval status.", {
    project_dir: pathArg, slide_number: slideNumber, approved: z.boolean(),
  }, async ({ project_dir, slide_number, approved }) => ({
    approvedSlides: await store.setSlideApproval(project_dir, slide_number, approved),
  }));

  tool("ui_create_snapshot", "Save a snapshot and return the updated version list.", {
    project_dir: pathArg, ...snapshotInputs,
  }, ({ project_dir, ...options }) => withProjectRevision(project_dir, async () => {
    const snapshot = await store.createSnapshot(dataDir, project_dir, options);
    return { snapshot, snapshots: newestSnapshots((await store.loadProject(project_dir)).history) };
  }));

  tool("ui_toggle_milestone", "Update a snapshot's milestone status and note.", {
    ...snapshotIdInputs, milestone: z.boolean(), note: z.string().optional(),
  }, async ({ project_dir, snapshot_id, milestone, note }) => {
    const snapshot = await store.toggleMilestone(project_dir, snapshot_id, milestone, note);
    return { snapshot, snapshots: newestSnapshots((await store.loadProject(project_dir)).history) };
  });

  tool("ui_restore_snapshot", "Restore the project sources and deck from a snapshot.", restoreInputs, restore);

  tool("ui_verify_slides", "Verify the current deck and refresh slide previews.", {
    project_dir: pathArg, ...verificationInputs,
  }, (input) => verifyProjectDeck(input, input.project_dir));

  tool("ui_get_settings", "Read persistent Diapo PPT Studio user settings.", {}, async () => ({
    settings: await store.readSettings(dataDir),
  }));

  tool("ui_save_settings", "Save persistent Diapo PPT Studio user settings.", {
    theme: z.enum(["auto", "light", "dark"]).optional(),
    language: z.enum(["auto", "zh-CN", "en"]).optional(),
    defaultAspect: aspectArg,
    defaultProjectsDir: z.string().optional(),
    retentionCount: z.number().int().min(1).max(50).optional(),
    verifyWidth: z.number().int().min(640).max(3840).optional(),
    project_dir: pathArg.optional(),
  }, async ({ project_dir, ...patch }) => {
    const settings = await store.saveSettings(dataDir, patch);
    if (project_dir && patch.retentionCount !== undefined) {
      await store.updateProject(dataDir, project_dir, { retentionCount: settings.retentionCount });
    }
    return { settings };
  });

  tool("ui_run_doctor", "Check the Python, browser, PowerPoint, and Git dependencies.", {
    auto_setup: z.boolean().optional(),
  }, ({ auto_setup }) => runner.runDoctor(dataDir, { autoSetup: auto_setup }));

  tool("ui_register_project", "Register an existing project folder and make it active.", {
    project_dir: pathArg, title: pathArg.optional(), template_path: pathArg.optional(),
  }, async ({ project_dir, title, template_path }) => {
    const project = await store.registerProject(dataDir, project_dir);
    const patch = {};
    if (title !== undefined) patch.title = title;
    if (template_path !== undefined) patch.templatePath = resolve(project.projectDir, template_path);
    if (Object.keys(patch).length) await store.updateProject(dataDir, project.workspaceFile, patch);
    return getProjectState({ workspace_file: project.workspaceFile });
  });

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await createStudioServer({ dataDir: resolveDataDir() }).connect(new StdioServerTransport());
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
