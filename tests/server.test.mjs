import assert from "node:assert/strict";
import childProcess, { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { findVenvPython } from "../engine/ppt-tools.mjs";
import { within } from "../engine/render-graphic.mjs";
import { buildServer } from "../scripts/build-server.mjs";
import { buildEngineEnv, ensurePythonEnv, inspectDeckShapes } from "../src/engine-runner.mjs";
import { PLUGIN_ROOT, UI_DIST_PATH, resolveDataDir } from "../src/paths.mjs";
import { initProject, loadProject } from "../src/project-store.mjs";
import { createStudioServer } from "../src/server.mjs";

const projectDir = resolve("example project");
const dataDir = resolve("test data");
const resourceUri = "ui://ppt-studio/app.html";
const engineResult = { ok: true, stdout: "engine output", stderr: "" };
const opcLine = "[OK] OPC valid: 2 slides";
const visualResult = {
  ok: true,
  stdout: `${opcLine}\n[OK] PowerPoint Open2007 (OpenAndRepair=False): OPC=2, COM=2, PNG=2\n[OK] Preview: published`,
  stderr: "",
};
const published = { ok: true, opcValid: true, visualVerified: true, previewPublished: true, stdout: visualResult.stdout };

async function fixture(t, projectDir = resolve("example project")) {
  const workspaceFile = join(projectDir, "example.pptstudio.json");
  const project = {
    projectDir, workspaceFile, title: "Example", templatePath: "", deckPath: "output/example.pptx",
    buildScript: "src/build.py", previewDir: "output/preview/example-pptx", approvedSlides: [1], previewStale: false,
  };
  const registry = { activeProjectDir: projectDir, activeWorkspaceFile: workspaceFile, projects: [{ projectDir, workspaceFile, title: project.title }] };
  const annotations = [
    { id: "ann-1", slideNumber: 1, kind: "pin", status: "open", comment: "Check equation" },
    { id: "ann-2", slideNumber: 1, kind: "shape", status: "resolved", comment: "Review title" },
  ];
  const snapshots = [
    { id: "snap-0001", createdAt: "2026-01-01T00:00:00Z", changedSlides: [1], slides: { 1: "old" } },
    { id: "snap-0002", createdAt: "2026-01-02T00:00:00Z", changedSlides: [2], slides: { 1: "same", 2: "old" } },
  ];
  const preview = [
    { slideNumber: 2, sha256: "new", filename: "slide-02.png", exists: true },
    { slideNumber: 1, sha256: "same", filename: "slide-01.png", exists: true },
  ];
  const recentCommits = [{ hash: "abc", date: "2026-01-01", message: "Initial project" }];
  const settings = {
    version: 1, theme: "auto", language: "auto", defaultAspect: "16:9",
    defaultProjectsDir: "", retentionCount: 5, verifyWidth: 1600,
  };
  const calls = [];
  const store = {
    readSettings(dir) {
      assert.equal(dir, dataDir);
      return { ...settings };
    },
    saveSettings(dir, patch) {
      assert.equal(dir, dataDir);
      calls.push(["saveSettings", patch]);
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) settings[key] = key === "defaultProjectsDir" ? value.trim() : value;
      }
      return { ...settings };
    },
    listProjects(dir) {
      assert.equal(dir, dataDir);
      return registry;
    },
    registerProject(dir, folder) {
      assert.deepEqual([dir, folder], [dataDir, projectDir]);
      registry.activeProjectDir = folder;
      registry.activeWorkspaceFile = workspaceFile;
      return project;
    },
    initProject(dir, options) {
      calls.push(["init", dir, options]);
      return { project, gitCommit: "abc" };
    },
    loadProject(folder) {
      assert.ok([projectDir, workspaceFile].includes(folder), folder);
      return { project, annotations: { version: 1, items: annotations }, history: { snapshots } };
    },
    updateProject(dir, folder, patch) {
      assert.equal(dir, dataDir);
      assert.ok([projectDir, workspaceFile].includes(folder), folder);
      calls.push(["update", patch]);
      Object.assign(project, patch);
      registry.projects[0].title = project.title;
    },
    getProjectContext(dir, folder) {
      calls.push(["context", dir, folder]);
      return { project, openAnnotations: annotations.filter((item) => item.status === "open"), settings: { ...settings } };
    },
    upsertAnnotation(folder, annotation) {
      assert.equal(folder, projectDir);
      const saved = { ...annotation, id: "ann-3", status: "open" };
      annotations.push(saved);
      return saved;
    },
    deleteAnnotation(folder, id) {
      assert.equal(folder, projectDir);
      const index = annotations.findIndex((item) => item.id === id);
      if (index < 0) return { deleted: false };
      annotations.splice(index, 1);
      return { deleted: true };
    },
    resolveAnnotations(folder, ids, note) {
      assert.equal(folder, projectDir);
      const matches = annotations.filter((item) => ids.includes(item.id));
      for (const item of matches) Object.assign(item, { status: "resolved", resolutionNote: note });
      return matches;
    },
    setSlideApproval(folder, number, approved) {
      assert.equal(folder, projectDir);
      assert.equal(approved, true);
      return (project.approvedSlides = [1, number]);
    },
    createSnapshot(dir, folder, options) {
      assert.equal(dir, dataDir);
      assert.ok([projectDir, workspaceFile].includes(folder), folder);
      calls.push(["snapshot", options]);
      const snapshot = {
        id: "snap-0003", createdAt: "2026-01-03T00:00:00Z", changedSlides: [2], slides: {},
        note: options.note ?? "", milestone: options.milestone ?? false,
      };
      snapshots.push(snapshot);
      return snapshot;
    },
    toggleMilestone(folder, id, milestone, note) {
      assert.equal(folder, projectDir);
      const snapshot = snapshots.find((item) => item.id === id);
      return Object.assign(snapshot, { milestone, note });
    },
    restoreSnapshot(dir, folder, id, options) {
      assert.deepEqual([dir, folder], [dataDir, projectDir]);
      calls.push(["restore", options]);
      project.previewStale = true;
      return {
        restoredDeck: true, restoredSources: true, gitCommit: "abc", previewStale: true,
        snapshot: snapshots.find((item) => item.id === id),
      };
    },
    readSlideImageDataUrl(folder, options) {
      assert.equal(folder, projectDir);
      calls.push(["image", options]);
      return {
        slideNumber: options.slideNumber, snapshotId: options.snapshotId ?? null,
        dataUrl: "data:image/png;base64,dGVzdA==", mimeType: "image/png", sha256: "old",
      };
    },
    listPreviewSlides(folder, id) {
      assert.equal(folder, workspaceFile);
      if (!id) return preview;
      const { slides } = snapshots.find((item) => item.id === id);
      return Object.entries(slides).map(([number, sha256]) => ({
        slideNumber: Number(number), sha256, filename: sha256 + ".png", exists: true,
      }));
    },
    getRecentGitLog(folder) {
      assert.equal(folder, projectDir);
      return recentCommits;
    },
  };
  const runner = {
    runDoctor(dir, options) {
      calls.push(["doctor", dir, options]);
      return { ok: true, checks: [] };
    },
    runEnginePython(dir, script, args, options) {
      calls.push([script, dir, args, options]);
      return script === "verify-deck.py" ? visualResult : engineResult;
    },
    pickNativePath(dir, options) {
      calls.push(["pick", dir, options]);
      return options.mode === "pptx" ? { canceled: true, path: null } : { canceled: false, path: "Selected path" };
    },
    runUserPython(dir, script, args, options) {
      calls.push(["build", dir, script, args, options]);
      return engineResult;
    },
    runRenderGraphic(dir, options) {
      calls.push(["render", dir, options]);
      return engineResult;
    },
    inspectDeckShapes(dir, deck, number) {
      calls.push(["shapes", dir, deck, number]);
      return {
        widthIn: 13.333, heightIn: 7.5, slideCount: 2,
        slides: [{ slideNumber: number, shapes: [{
          index: 0, name: "!!title", type: "PLACEHOLDER", isAnchor: true,
          leftIn: -0.2, topIn: 1, widthIn: 6, heightIn: 2,
          text: "A title", fontSizePt: 20, align: "LEFT", childCount: 5,
        }] }],
      };
    },
  };
  const server = createStudioServer({ dataDir, store, runner });
  return { ...await connect(t, server), project, registry, annotations, preview, calls, snapshots, runner, settings };
}

async function connect(t, server) {
  const client = new Client({ name: "studio-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  t.after(() => client.close());

  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  async function structured(name, args) {
    const result = await call(name, args);
    assert.equal(result.isError, undefined, result.content[0]?.text);
    assert.equal(result.content[0].type, "text");
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
    return result.structuredContent;
  }
  return { client, call, structured };
}

test("registers all tools with the Studio entrypoint and App visibility metadata", async (t) => {
  const { client } = await fixture(t);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.filter(({ name }) => name.startsWith("ppt_")).map(({ name }) => name).sort(), [
    "ppt_add_morph", "ppt_annotation_resolve", "ppt_clone_template", "ppt_doctor",
    "ppt_inspect_template", "ppt_open_studio", "ppt_project_context", "ppt_project_init",
    "ppt_render_graphic", "ppt_run_build", "ppt_snapshot_create", "ppt_snapshot_restore", "ppt_verify_deck",
  ]);
  assert.deepEqual(tools.filter(({ name }) => name.startsWith("ui_")).map(({ name }) => name).sort(), [
    "ui_create_project", "ui_create_snapshot", "ui_delete_annotation", "ui_get_project_state", "ui_get_settings",
    "ui_get_slide_image", "ui_get_slide_shapes", "ui_list_projects", "ui_open_workspace", "ui_pick_path",
    "ui_register_project", "ui_restore_snapshot", "ui_run_doctor", "ui_save_annotation", "ui_save_settings",
    "ui_set_slide_approval", "ui_toggle_milestone", "ui_verify_slides",
  ]);
  for (const tool of tools) {
    if (tool.name.startsWith("ui_")) assert.deepEqual(tool._meta, { ui: { visibility: ["app"] } });
    else assert.equal(tool._meta?.ui?.visibility, undefined);
  }
  const entrypoint = tools.find(({ name }) => name === "ppt_open_studio");
  assert.equal(entrypoint.inputSchema.required?.length ?? 0, 0);
  assert.deepEqual(entrypoint._meta, {
    ui: { resourceUri },
    "com.google.antigravity/ui": {
      entrypoints: [{ type: "aux_pane", title: "Diapo PPT Studio" }, { type: "global", title: "Diapo PPT Studio" }],
    },
  });
});

test("lists the HTML resource and re-reads the file and environment override on every request", async (t) => {
  const { client } = await fixture(t);
  const mimeType = "text/html;profile=mcp-app";
  const _meta = { ui: { prefersBorder: false } };
  assert.deepEqual((await client.listResources()).resources, [{ name: "Diapo PPT Studio", uri: resourceUri, mimeType, _meta }]);

  const original = process.env.AGY_PPT_UI_HTML;
  const temp = await mkdtemp(resolve(tmpdir(), "ppt-studio-resource-"));
  t.after(async () => {
    if (original === undefined) delete process.env.AGY_PPT_UI_HTML;
    else process.env.AGY_PPT_UI_HTML = original;
    await rm(temp, { recursive: true, force: true });
  });
  const read = async () => (await client.readResource({ uri: resourceUri })).contents[0];
  delete process.env.AGY_PPT_UI_HTML;
  assert.deepEqual(await read(), { uri: resourceUri, mimeType, _meta, text: await readFile(UI_DIST_PATH, "utf8") });
  process.env.AGY_PPT_UI_HTML = resolve(temp, "override.html");
  await writeFile(process.env.AGY_PPT_UI_HTML, "<p>一</p>");
  assert.deepEqual(await read(), { uri: resourceUri, mimeType, _meta, text: "<p>一</p>" });
  await writeFile(process.env.AGY_PPT_UI_HTML, "<p>二</p>");
  assert.equal((await read()).text, "<p>二</p>");
  process.env.AGY_PPT_UI_HTML = resolve(temp, "another.html");
  await writeFile(process.env.AGY_PPT_UI_HTML, "<p>三</p>");
  assert.equal((await read()).text, "<p>三</p>");
});

test("returns live, snapshot, and empty state, with metadata-only entrypoint results", async (t) => {
  const { call, structured, registry, calls, annotations, settings } = await fixture(t);
  assert.deepEqual(await structured("ui_list_projects"), registry);
  const live = await structured("ui_get_project_state");
  assert.equal(live.selectedSnapshotId, null);
  assert.deepEqual(live.snapshots.map(({ id }) => id), ["snap-0002", "snap-0001"]);
  assert.deepEqual(live.slides, [
    { slideNumber: 1, sha256: "same", approved: true, openAnnotationCount: 1, changedFromPrev: false },
    { slideNumber: 2, sha256: "new", approved: false, openAnnotationCount: 0, changedFromPrev: true },
  ]);
  assert.equal(live.annotations.length, 2);
  assert.equal(live.recentCommits[0].hash, "abc");
  assert.deepEqual(live.settings, settings);
  const historical = await structured("ui_get_project_state", { project_dir: projectDir, snapshot_id: "snap-0001" });
  assert.equal(historical.selectedSnapshotId, "snap-0001");
  assert.deepEqual(historical.slides, [{ ...live.slides[0], sha256: "old", changedFromPrev: true }]);
  const missing = await call("ui_get_project_state", { project_dir: projectDir, snapshot_id: "missing" });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /Snapshot not found/);
  assert.deepEqual((await call("ppt_open_studio")).structuredContent, live);
  const opened = await call("ppt_open_studio", { project_dir: projectDir, slide_number: 2 });
  assert.deepEqual(opened.structuredContent, { ...live, focusSlideNumber: 2 });
  assert.doesNotMatch(JSON.stringify(opened), /base64/);
  assert.equal(calls.some(([kind]) => kind === "image"), false);

  annotations[0].comment = "字".repeat(70_000);
  const large = await call("ppt_open_studio", { slide_number: 1 });
  assert.ok(Buffer.byteLength(JSON.stringify(large), "utf8") < 200_000);
  assert.deepEqual(Object.keys(large.structuredContent).sort(), [...Object.keys(live), "focusSlideNumber"].sort());
  assert.equal(large.structuredContent.project.projectDir, projectDir);
  assert.equal(large.structuredContent.focusSlideNumber, 1);
  assert.equal((await structured("ui_get_project_state")).annotations[0].comment.length, 70_000);

  registry.activeProjectDir = null;
  registry.activeWorkspaceFile = null;
  registry.projects = [];
  const empty = await structured("ui_get_project_state");
  assert.deepEqual(empty, {
    activeProjectDir: null, activeWorkspaceFile: null, projects: [], project: null, annotations: [], snapshots: [],
    selectedSnapshotId: null, slides: [], recentCommits: [], settings,
  });
  assert.deepEqual((await call("ppt_open_studio")).structuredContent, empty);
});

test("maps model tool arguments to store calls and engine CLI options", async (t) => {
  const { structured, project, calls } = await fixture(t);
  assert.deepEqual(await structured("ppt_doctor", { auto_setup: true }), { ok: true, checks: [] });
  assert.deepEqual(calls.at(-1), ["doctor", dataDir, { autoSetup: true }]);
  const init = {
    project_dir: projectDir, title: "Example", template_path: "base.potx", aspect: "4:3",
  };
  assert.deepEqual(await structured("ppt_project_init", init), { project, gitCommit: "abc" });
  assert.deepEqual(calls.at(-1), ["init", dataDir, {
    projectDir, title: "Example", templatePath: "base.potx", aspect: "4:3",
  }]);
  const context = await structured("ppt_project_context");
  assert.deepEqual(calls.at(-1), ["context", dataDir, undefined]);
  assert.deepEqual(context.openAnnotations.map(({ id }) => id), ["ann-1"]);

  assert.deepEqual(await structured("ppt_inspect_template", {
    template_path: "base.potx", no_preview: true, com_timeout: 240,
  }), engineResult);
  assert.deepEqual(calls.at(-1), [
    "inspect-template.py", dataDir, [resolve("base.potx"), "--no-preview", "--com-timeout", "240"], { timeoutMs: 300_000 },
  ]);
  assert.deepEqual(await structured("ppt_clone_template", {
    project_dir: projectDir, template_path: "base.potx", pages: [1, 2, 2], out_path: "output/cloned.pptx", fill_json: "fill.json",
  }), engineResult);
  assert.deepEqual(calls.at(-2), ["clone-from-template.py", dataDir, [
    resolve(projectDir, "base.potx"), "--pages", "1,2,2", "-o", resolve(projectDir, "output/cloned.pptx"),
    "--fill", resolve(projectDir, "fill.json"),
  ], { cwd: projectDir }]);
  assert.deepEqual(calls.at(-1), ["update", {
    templatePath: resolve(projectDir, "base.potx"), deckPath: "output/cloned.pptx", previewDir: "output/preview/cloned-pptx",
  }]);
  assert.deepEqual(await structured("ppt_render_graphic", {
    input_html: "diagram.html", out_png: "diagram.png", width: 640, height: 360, scale: 1.5, transparent: true,
  }), engineResult);
  assert.deepEqual(calls.at(-1), ["render", dataDir, {
    input: "diagram.html", out: "diagram.png", width: 640, height: 360, scale: 1.5, transparent: true,
  }]);
  assert.deepEqual(await structured("ppt_add_morph", {
    input_pptx: "deck.pptx", in_place: true, option: "byWord", duration: 300, slides: "2-3",
    anchored_only: true, dedupe_names: true,
  }), engineResult);
  assert.deepEqual(calls.at(-1), ["add-morph.py", dataDir, [
    resolve("deck.pptx"), "--in-place", "--duration", "300", "--option", "byWord", "--slides", "2-3",
    "--anchored-only", "--dedupe-names",
  ], undefined]);
  assert.deepEqual(await structured("ppt_run_build", { project_dir: projectDir }), engineResult);
  assert.deepEqual(calls.at(-1), ["build", dataDir, resolve(projectDir, "src/build.py"), [], { cwd: projectDir }]);
  await structured("ppt_run_build", { project_dir: projectDir, script_path: "src/custom.py" });
  assert.equal(calls.at(-1)[2], resolve(projectDir, "src/custom.py"));

  const { resolvedAnnotations } = await structured("ppt_annotation_resolve", {
    project_dir: projectDir, annotation_ids: ["ann-1"], resolution_note: "Fixed", handoff_note: "",
  });
  assert.equal(resolvedAnnotations[0].resolutionNote, "Fixed");
  assert.equal(resolvedAnnotations[0].status, "resolved");
  assert.deepEqual(calls.at(-1), ["update", { handoffNote: "" }]);
  const { snapshot } = await structured("ppt_snapshot_create", { project_dir: projectDir, note: "Review", milestone: true });
  assert.equal(snapshot.note, "Review");
  assert.equal(snapshot.milestone, true);
  assert.deepEqual(await structured("ppt_snapshot_restore", { project_dir: projectDir, snapshot_id: snapshot.id }), {
    restoredDeck: true, restoredSources: true, gitCommit: "abc", snapshot, previewStale: true,
  });
});

test("creates, inspects and opens a moved workspace through the MCP tools", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ppt-studio-workspace-mcp-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, "Project");
  const source = join(root, "original.potx");
  await writeFile(source, "template fixture");
  const runner = {
    async runEnginePython(_dataDir, script, args, options) {
      assert.equal(script, "inspect-template.py");
      assert.deepEqual(args, [join(options.cwd, "template", "original.potx"), "--no-preview"]);
      assert.equal(await readFile(args[0], "utf8"), "template fixture");
      return engineResult;
    },
  };
  const { call, structured } = await connect(t, createStudioServer({ dataDir: join(root, "data"), runner }));
  const created = await structured("ui_create_project", {
    project_dir: dir, title: "Studio Demo", template_path: source, aspect: "4:3",
  });
  await rm(source);
  assert.equal(created.project.schemaVersion, 2);
  assert.equal(created.project.aspect, "4:3");
  assert.equal(created.activeWorkspaceFile, join(dir, "studio-demo.pptstudio.json"));
  assert.equal(created.project.templatePath, join(dir, "template", "original.potx"));
  assert.deepEqual(created, await structured("ui_get_project_state", { project_dir: dir }));
  assert.deepEqual(created, await structured("ui_get_project_state", { workspace_file: created.activeWorkspaceFile }));
  assert.deepEqual(await structured("ppt_inspect_template", { project_dir: dir, no_preview: true }), engineResult);

  const moved = join(root, "Moved");
  await rename(dir, moved);
  const workspaceFile = join(moved, "studio-demo.pptstudio.json");
  const reopened = await structured("ui_open_workspace", { workspace_file: workspaceFile });
  assert.equal(reopened.activeProjectDir, moved);
  assert.equal(reopened.activeWorkspaceFile, workspaceFile);
  assert.equal(reopened.project.templatePath, join(moved, "template", "original.potx"));
  assert.equal(reopened.projects.length, 1);
  assert.deepEqual(await structured("ui_get_project_state"), reopened);
  assert.deepEqual((await call("ppt_open_studio", { workspace_file: workspaceFile })).structuredContent, reopened);
  assert.deepEqual((await structured("ppt_project_context", { workspace_file: workspaceFile })).project, reopened.project);
  assert.deepEqual(await structured("ppt_inspect_template", { project_dir: moved, no_preview: true }), engineResult);

  const modelSource = join(root, "model.pptx");
  await writeFile(modelSource, "second template");
  const initialized = await structured("ppt_project_init", { project_dir: join(root, "Model"), template_path: modelSource });
  assert.equal(initialized.project.template.file, "template/model.pptx");
  assert.equal(await readFile(initialized.project.templatePath, "utf8"), "second template");
});

test("handles project registration, image and shape reads, annotations, approvals, and snapshot changes", async (t) => {
  const { structured, calls } = await fixture(t);
  const registered = await structured("ui_register_project", {
    project_dir: projectDir, title: "Registered", template_path: "templates/base.potx",
  });
  assert.deepEqual(registered, await structured("ui_get_project_state", { project_dir: projectDir }));
  assert.equal(registered.project.title, "Registered");
  assert.equal(registered.project.templatePath, resolve(projectDir, "templates/base.potx"));

  assert.deepEqual(await structured("ui_get_slide_image", {
    project_dir: projectDir, slide_number: 1, snapshot_id: "snap-0001",
  }), { slideNumber: 1, snapshotId: "snap-0001", dataUrl: "data:image/png;base64,dGVzdA==", sha256: "old" });
  assert.deepEqual(calls.at(-1), ["image", { slideNumber: 1, snapshotId: "snap-0001" }]);
  assert.deepEqual(await structured("ui_get_slide_shapes", { project_dir: projectDir, slide_number: 2 }), {
    widthIn: 13.333, heightIn: 7.5, slideNumber: 2,
    shapes: [{
      index: 0, name: "!!title", type: "PLACEHOLDER", isAnchor: true, leftIn: -0.2, topIn: 1, widthIn: 6,
      heightIn: 2, text: "A title", fontSizePt: 20, align: "LEFT",
    }],
  });
  assert.deepEqual(calls.at(-1), ["shapes", dataDir, resolve(projectDir, "output/example.pptx"), 2]);

  const annotation = {
    slideNumber: 2, kind: "shape", xIn: 1, yIn: 2, wIn: 3, hIn: 4, shapeIndex: 0, shapeName: "title", comment: "Check",
  };
  const saved = await structured("ui_save_annotation", { project_dir: projectDir, annotation });
  assert.deepEqual(saved.annotation, { ...annotation, id: "ann-3", status: "open" });
  assert.deepEqual(saved.annotations.at(-1), saved.annotation);
  const deleted = await structured("ui_delete_annotation", { project_dir: projectDir, annotation_id: "ann-3" });
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.annotations.length, 2);
  assert.deepEqual(await structured("ui_set_slide_approval", { project_dir: projectDir, slide_number: 2, approved: true }), {
    approvedSlides: [1, 2],
  });

  const created = await structured("ui_create_snapshot", { project_dir: projectDir, note: "Ready" });
  assert.equal(created.snapshot.id, "snap-0003");
  assert.deepEqual(created.snapshots[0], created.snapshot);
  const milestone = await structured("ui_toggle_milestone", {
    project_dir: projectDir, snapshot_id: created.snapshot.id, milestone: true, note: "Approved",
  });
  assert.equal(milestone.snapshot.milestone, true);
  assert.equal(milestone.snapshot.note, "Approved");
  assert.deepEqual(await structured("ui_restore_snapshot", {
    project_dir: projectDir, snapshot_id: milestone.snapshot.id, force_target: true,
  }), {
    restoredDeck: true, restoredSources: true, gitCommit: "abc", snapshot: milestone.snapshot, previewStale: true,
  });
  assert.deepEqual(calls.at(-1), ["restore", { forceTarget: true }]);
  await structured("ppt_snapshot_restore", { project_dir: projectDir, snapshot_id: milestone.snapshot.id, force_target: true });
  assert.deepEqual(calls.at(-1), ["restore", { forceTarget: true }]);
});

test("verifies the requested deck and snapshots the actual output paths after success", async (t) => {
  const { structured, preview, calls, runner } = await fixture(t);
  const app = await structured("ui_verify_slides", { project_dir: projectDir, width: 640, slides: "2" });
  assert.deepEqual(app, { ...published, previewDir: resolve(projectDir, "output/preview/example-pptx"), slides: preview });
  assert.deepEqual(calls.at(-1), ["verify-deck.py", dataDir, [
    resolve(projectDir, "output/example.pptx"), "--out", resolve(projectDir, "output/preview"), "--width", "640", "--slides", "2",
  ], { cwd: projectDir, returnFailure: true }]);
  const model = await structured("ppt_verify_deck", {
    project_dir: projectDir, deck_path: "output/alternate.pptx", out_dir: "custom previews", slides: [1, 2],
    com_timeout: 180, create_snapshot: true, snapshot_note: "Verified",
  });
  assert.equal(model.snapshot.note, "Verified");
  assert.deepEqual(model.slides, preview);
  assert.deepEqual(calls.at(-3), ["verify-deck.py", dataDir, [
    resolve(projectDir, "output/alternate.pptx"), "--out", resolve(projectDir, "custom previews"),
    "--slides", "1,2", "--com-timeout", "180",
  ], { cwd: projectDir, timeoutMs: 240_000, returnFailure: true }]);
  assert.deepEqual(calls.at(-2), ["update", {
    deckPath: "output/alternate.pptx", previewDir: "custom previews/alternate-pptx", previewStale: false,
  }]);
  assert.deepEqual(calls.at(-1), ["snapshot", {
    note: "Verified", deckPath: resolve(projectDir, "output/alternate.pptx"), previewDir: resolve(projectDir, "custom previews/alternate-pptx"),
  }]);
  assert.deepEqual(await structured("ppt_verify_deck", { deck_path: "standalone.pptx" }), {
    ...published, stdout: visualResult.stdout, previewDir: resolve("preview/standalone-pptx"), slides: [],
  });

  const marker = calls.length;
  runner.runEnginePython = () => ({ ok: false, stdout: "Verification failed" });
  assert.deepEqual(await structured("ui_verify_slides", { project_dir: projectDir, create_snapshot: true }), {
    ok: false, opcValid: false, visualVerified: false, previewPublished: false, stdout: "Verification failed", slides: [],
  });
  assert.equal(calls.length, marker);
});

test("migrates unmanaged and invalid preview manifests only after full visual publication", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ppt-studio-legacy-preview-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { call, structured, project, preview, calls, runner } = await fixture(t, dir);
  const oldDir = join(dir, "output", "preview", "legacy-export");
  project.previewDir = "output/preview/legacy-export";
  await mkdir(oldDir, { recursive: true });
  const oldSlide = join(oldDir, "slide-1.png");
  await writeFile(oldSlide, "original PNG");
  const marker = join(oldDir, ".agy-ppt-preview");
  await mkdir(join(dir, "output", "preview-studio"));

  for (const manifest of [null, "AGY PPT Studio preview v1\n", '{"version":2}', '{"version":2,"files":[]}']) {
    if (manifest !== null) await writeFile(marker, manifest);
    const result = await call("ui_verify_slides", { project_dir: dir, slides: "1" });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /run full verification/i);
  }
  assert.deepEqual(calls, []);

  const run = runner.runEnginePython;
  const skipped = `${opcLine}\n[INFO] PowerPoint visual verification skipped: Windows COM is unavailable.`;
  project.previewStale = true;
  runner.runEnginePython = () => ({ ok: true, stdout: skipped });
  assert.deepEqual(await structured("ui_verify_slides", { project_dir: dir, create_snapshot: true }), {
    ok: true, opcValid: true, visualVerified: false, previewPublished: false, stdout: skipped, slides: [],
  });
  runner.runEnginePython = () => ({ ok: false, stdout: opcLine, stderr: "[FAIL] PowerPoint export failed" });
  assert.deepEqual(await structured("ui_verify_slides", { project_dir: dir, create_snapshot: true }), {
    ok: false, opcValid: true, visualVerified: false, previewPublished: false,
    stdout: `${opcLine}\n[FAIL] PowerPoint export failed`, slides: [],
  });
  assert.equal(project.previewDir, "output/preview/legacy-export");
  assert.equal(project.previewStale, true);
  assert.deepEqual(calls, []);

  runner.runEnginePython = run;
  const newBase = join(dir, "output", "preview-studio-2");
  const newPreview = join(newBase, "example-pptx");
  const result = await structured("ui_verify_slides", { project_dir: dir, create_snapshot: true });
  assert.deepEqual(result.slides, preview);
  assert.equal(result.previewDir, newPreview);
  assert.equal(project.previewDir, "output/preview-studio-2/example-pptx");
  assert.equal(project.previewStale, false);
  assert.equal(result.snapshot.id, "snap-0003");
  assert.equal(calls[0][2][2], newBase);
  assert.equal(await readFile(oldSlide, "utf8"), "original PNG");
  assert.equal(await readFile(marker, "utf8"), '{"version":2,"files":[]}');

  await mkdir(newPreview, { recursive: true });
  await writeFile(join(newPreview, ".agy-ppt-preview"), JSON.stringify({ version: 2, files: { "slide-1.png": "a".repeat(64) } }));
  project.previewStale = true;
  const stale = await call("ppt_verify_deck", { project_dir: dir, deck_path: project.deckPath, slides: [1] });
  assert.equal(stale.isError, true);
  assert.match(stale.content[0].text, /preview is stale/i);
  project.previewStale = false;
  assert.equal((await structured("ui_verify_slides", { project_dir: dir, slides: [1] })).previewDir, newPreview);
  assert.equal(calls.at(-1)[2][2], newBase);
});

test("forwards native picker arguments and returns selected paths or cancellation", async (t) => {
  const { structured, calls } = await fixture(t);
  assert.deepEqual(await structured("ui_pick_path", { mode: "template", initial_dir: "dir", title: "Select a template" }), {
    canceled: false, path: "Selected path",
  });
  assert.deepEqual(calls.at(-1), ["pick", dataDir, { mode: "template", initialDir: "dir", title: "Select a template" }]);
  assert.deepEqual(await structured("ui_pick_path", { mode: "workspace", title: "Open a workspace" }), {
    canceled: false, path: "Selected path",
  });
  assert.deepEqual(calls.at(-1), ["pick", dataDir, { mode: "workspace", initialDir: undefined, title: "Open a workspace" }]);
  assert.deepEqual(await structured("ui_pick_path", { mode: "pptx" }), { canceled: true, path: null });
});

test("reads and saves settings, syncs project retentionCount, runs UI doctor, and applies default verifyWidth", async (t) => {
  const { structured, calls, project, settings } = await fixture(t);
  assert.deepEqual(await structured("ui_get_settings"), { settings });

  // Saving non-retention fields does not touch project even if project_dir is supplied.
  const themed = await structured("ui_save_settings", {
    theme: "dark",
    language: "en",
    defaultAspect: "4:3",
    defaultProjectsDir: "  D:/slides  ",
    verifyWidth: 2400,
    project_dir: projectDir,
  });
  assert.deepEqual(themed, {
    settings: {
      version: 1, theme: "dark", language: "en", defaultAspect: "4:3",
      defaultProjectsDir: "D:/slides", retentionCount: 5, verifyWidth: 2400,
    },
  });
  assert.equal(calls.some(([kind]) => kind === "update"), false);

  // Saving retentionCount with project_dir updates the active project's retentionCount.
  const retained = await structured("ui_save_settings", {
    retentionCount: 10,
    project_dir: projectDir,
  });
  assert.equal(retained.settings.retentionCount, 10);
  assert.equal(project.retentionCount, 10);
  assert.deepEqual(calls.at(-1), ["update", { retentionCount: 10 }]);

  // Saving retentionCount without project_dir only updates global settings.
  const marker = calls.length;
  const globalOnly = await structured("ui_save_settings", { retentionCount: 3 });
  assert.equal(globalOnly.settings.retentionCount, 3);
  assert.equal(calls.slice(marker).some(([kind]) => kind === "update"), false);

  // ui_run_doctor delegates to runner.runDoctor.
  assert.deepEqual(await structured("ui_run_doctor", {}), { ok: true, checks: [] });
  assert.deepEqual(calls.at(-1), ["doctor", dataDir, { autoSetup: undefined }]);
  assert.deepEqual(await structured("ui_run_doctor", { auto_setup: true }), { ok: true, checks: [] });
  assert.deepEqual(calls.at(-1), ["doctor", dataDir, { autoSetup: true }]);

  // ui_verify_slides defaults width to settings.verifyWidth when omitted and != 1600.
  await structured("ui_verify_slides", { project_dir: projectDir });
  assert.deepEqual(calls.at(-1), ["verify-deck.py", dataDir, [
    resolve(projectDir, "output/example.pptx"), "--out", resolve(projectDir, "output/preview"), "--width", "2400",
  ], { cwd: projectDir, returnFailure: true }]);

  // ppt_verify_deck also defaults width to settings.verifyWidth when omitted (project and standalone).
  await structured("ppt_verify_deck", { project_dir: projectDir, deck_path: "output/example.pptx" });
  assert.deepEqual(calls.at(-1), ["verify-deck.py", dataDir, [
    resolve(projectDir, "output/example.pptx"), "--out", resolve(projectDir, "output/preview"), "--width", "2400",
  ], { cwd: projectDir, returnFailure: true }]);
  await structured("ppt_verify_deck", { deck_path: "standalone.pptx" });
  assert.deepEqual(calls.at(-1), ["verify-deck.py", dataDir, [
    resolve("standalone.pptx"), "--out", resolve("preview"), "--width", "2400",
  ], { cwd: process.cwd(), returnFailure: true }]);

  // Explicit width overrides settings.verifyWidth on both ui_verify_slides and ppt_verify_deck.
  await structured("ui_verify_slides", { project_dir: projectDir, width: 1280 });
  assert.deepEqual(calls.at(-1), ["verify-deck.py", dataDir, [
    resolve(projectDir, "output/example.pptx"), "--out", resolve(projectDir, "output/preview"), "--width", "1280",
  ], { cwd: projectDir, returnFailure: true }]);
  await structured("ppt_verify_deck", { project_dir: projectDir, deck_path: "output/example.pptx", width: 1920 });
  assert.deepEqual(calls.at(-1), ["verify-deck.py", dataDir, [
    resolve(projectDir, "output/example.pptx"), "--out", resolve(projectDir, "output/preview"), "--width", "1920",
  ], { cwd: projectDir, returnFailure: true }]);

  // When verifyWidth is reset to 1600, --width is omitted (engine default is 1600).
  await structured("ui_save_settings", { verifyWidth: 1600 });
  await structured("ui_verify_slides", { project_dir: projectDir });
  assert.deepEqual(calls.at(-1), ["verify-deck.py", dataDir, [
    resolve(projectDir, "output/example.pptx"), "--out", resolve(projectDir, "output/preview"),
  ], { cwd: projectDir, returnFailure: true }]);
  await structured("ppt_verify_deck", { project_dir: projectDir, deck_path: "output/example.pptx" });
  assert.deepEqual(calls.at(-1), ["verify-deck.py", dataDir, [
    resolve(projectDir, "output/example.pptx"), "--out", resolve(projectDir, "output/preview"),
  ], { cwd: projectDir, returnFailure: true }]);
});

test("persists settings via MCP tools across workspace creation and project retention updates", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ppt-studio-settings-mcp-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const testDataDir = join(root, "data");
  const dir = join(root, "Demo");
  const { call, structured } = await connect(t, createStudioServer({ dataDir: testDataDir }));

  const initial = await structured("ui_get_settings");
  assert.equal(initial.settings.retentionCount, 5);
  assert.equal(initial.settings.verifyWidth, 1600);

  // Empty ppt_project_context returns settings; ppt_project_init without project_dir fails when defaultProjectsDir is unset.
  const emptyCtx = await structured("ppt_project_context");
  assert.equal(emptyCtx.project, null);
  assert.deepEqual(emptyCtx.settings, initial.settings);
  const missingDir = await call("ppt_project_init", { title: "Needs Folder" });
  assert.equal(missingDir.isError, true);
  assert.match(missingDir.content[0].text, /project_dir is required.*defaultProjectsDir/i);

  const defaultProjectsDir = join(root, "AutoProjects");
  await structured("ui_save_settings", {
    theme: "light",
    language: "zh-CN",
    defaultAspect: "4:3",
    defaultProjectsDir,
    retentionCount: 3,
    verifyWidth: 1280,
  });

  // ppt_project_init with omitted project_dir and aspect uses saved defaultProjectsDir and defaultAspect.
  const autoCreated = await structured("ppt_project_init", { title: "AI Keynote" });
  assert.equal(dirname(autoCreated.project.projectDir), defaultProjectsDir);
  assert.match(autoCreated.project.projectDir, /\d{4}-\d{2}-\d{2}-ai-keynote$/);
  assert.equal(autoCreated.project.aspect, "4:3");
  assert.equal(autoCreated.project.review.retentionCount, 3);
  const secondAuto = await structured("ppt_project_init", { title: "AI Keynote" });
  assert.equal(secondAuto.project.projectDir, autoCreated.project.projectDir + "-2");

  const activeCtx = await structured("ppt_project_context");
  assert.equal(activeCtx.project.workspaceFile, secondAuto.project.workspaceFile);
  assert.equal(activeCtx.settings.defaultProjectsDir, defaultProjectsDir);
  assert.equal(activeCtx.settings.defaultAspect, "4:3");
  assert.equal(activeCtx.settings.verifyWidth, 1280);

  const created = await structured("ui_create_project", { project_dir: dir, title: "Settings Demo", aspect: "4:3" });
  assert.equal(created.project.review.retentionCount, 3);
  assert.equal(created.settings.retentionCount, 3);
  assert.equal(created.settings.theme, "light");

  const updated = await structured("ui_save_settings", { retentionCount: 10, project_dir: dir });
  assert.equal(updated.settings.retentionCount, 10);
  assert.equal(loadProject(dir).project.review.retentionCount, 10);
});

test("a restore queued during verification leaves the project stale after publication", async (t) => {
  const { structured, project, calls, runner } = await fixture(t);
  const { promise: started, resolve: start } = Promise.withResolvers();
  const { promise: finished, resolve: finish } = Promise.withResolvers();
  runner.runEnginePython = () => {
    start();
    return finished;
  };
  project.previewStale = true;
  const verification = structured("ui_verify_slides", { project_dir: projectDir, create_snapshot: true });
  await started;
  const restoration = structured("ui_restore_snapshot", { project_dir: projectDir, snapshot_id: "snap-0001" });
  await new Promise(setImmediate);
  assert.deepEqual(calls, []);
  finish(visualResult);
  assert.equal((await verification).previewPublished, true);
  assert.equal((await restoration).previewStale, true);
  assert.deepEqual(calls.map(([operation]) => operation), ["update", "snapshot", "restore"]);
  assert.equal(project.previewStale, true);
});

test("caps serialized model tool responses, logs and errors by UTF-8 byte count", async (t) => {
  const { call, runner, project, structured } = await fixture(t);
  const huge = "\u{1f31f}\u5b57".repeat(250_000);
  const withinLimit = (result) => assert.ok(Buffer.byteLength(JSON.stringify(result), "utf8") < 900_000);
  runner.runUserPython = () => ({ ok: true, stdout: `start\n${huge}\nend`, stderr: huge });
  const logs = await call("ppt_run_build", { project_dir: projectDir });
  withinLimit(logs);
  assert.match(logs.structuredContent.stdout, /^start[\s\S]*output truncated[\s\S]*end$/);
  assert.ok(!logs.structuredContent.stdout.includes("\uFFFD"));
  project.handoffNote = huge;
  const context = await call("ppt_project_context", { project_dir: projectDir });
  withinLimit(context);
  assert.equal(context.structuredContent.truncated, true);
  assert.equal((await structured("ui_get_project_state")).project.handoffNote, huge);
  runner.runUserPython = () => { throw new Error(huge); };
  const error = await call("ppt_run_build", { project_dir: projectDir });
  withinLimit(error);
  assert.equal(error.isError, true);
  assert.match(error.content[0].text, /output truncated/);
});

test("confines graphic files to whole path segments and handles Windows case", () => {
  const root = resolve("Canvas");
  assert.equal(within(root, root), true);
  assert.equal(within(root, join(root, "asset.png")), true);
  assert.equal(within(root, resolve("Canvas copy", "asset.png")), false);
  assert.equal(within(root, resolve("canvas", "asset.png")), process.platform === "win32");
});

async function runnerWithMockedExecFile(execFile) {
  const original = childProcess.execFile;
  execFile[promisify.custom] = (file, args, options) => new Promise((resolve, reject) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      if (error) reject(error);
      else resolve({ stdout, stderr });
    });
  });
  try {
    childProcess.execFile = execFile;
    syncBuiltinESMExports();
    return await import("../src/engine-runner.mjs?test-exec-file");
  } finally {
    childProcess.execFile = original;
    syncBuiltinESMExports();
  }
}

test("waits for in-flight Python initialization, probes dependencies and retries an incomplete venv", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ppt-studio-test-venv-"));
  const previous = process.env.AGY_PPT_DATA_DIR;
  t.after(async () => {
    if (previous === undefined) delete process.env.AGY_PPT_DATA_DIR;
    else process.env.AGY_PPT_DATA_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  });
  const local = join(dir, "local");
  process.env.AGY_PPT_DATA_DIR = join(dir, "other");
  const relativePython = process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python";
  const python = join(local, relativePython);
  const otherPython = join(process.env.AGY_PPT_DATA_DIR, relativePython);
  await mkdir(dirname(otherPython), { recursive: true });
  await writeFile(otherPython, "stub");
  assert.equal(findVenvPython(), otherPython);
  assert.equal(findVenvPython(local), "");

  const calls = [];
  const { ensurePythonEnv, pickNativePath } = await runnerWithMockedExecFile((file, args, options, callback) => {
    calls.push({ file, args, options, callback });
  });
  const first = ensurePythonEnv(local);
  const firstRejection = assert.rejects(first, /dependencies could not be imported/);
  assert.deepEqual(calls.map(({ file }) => file), ["uv"]);
  assert.equal(calls[0].options.env.UV_PROJECT_ENVIRONMENT, join(local, ".venv"));
  assert.equal(calls[0].options.env.PYTHONDONTWRITEBYTECODE, "1");
  assert.equal(buildEngineEnv(local, { PYTHONDONTWRITEBYTECODE: "" }).PYTHONDONTWRITEBYTECODE, "");
  await mkdir(dirname(python), { recursive: true });
  await writeFile(python, "stub");
  assert.equal(findVenvPython(local), python);
  const second = ensurePythonEnv(local);
  const secondRejection = assert.rejects(second, /dependencies could not be imported/);
  assert.equal(calls.length, 1);
  calls[0].callback(null, "", "");
  await new Promise(setImmediate);
  assert.deepEqual(calls.map(({ file }) => file), ["uv", python]);
  assert.match(calls[1].args[1], /import pptx, PIL, defusedxml, lxml.etree/);
  calls[1].callback(new Error("missing Pillow"));
  await Promise.all([firstRejection, secondRejection]);

  const retry = ensurePythonEnv(local);
  assert.equal(calls[2].file, python);
  calls[2].callback(new Error("still missing Pillow"));
  await new Promise(setImmediate);
  assert.equal(calls[3].file, "uv");
  calls[3].callback(null, "", "");
  await new Promise(setImmediate);
  assert.equal(calls[4].file, python);
  calls[4].callback(null, "", "");
  assert.equal(await retry, python);
  assert.equal(await ensurePythonEnv(local), python);
  assert.equal(calls.length, 5);

  const picking = pickNativePath(local, { mode: "workspace", initialDir: dir, title: "Open a workspace" });
  if (process.platform === "win32") {
    assert.equal(calls[5].file, "powershell.exe");
    assert.deepEqual(calls[5].args, [
      "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File",
      join(PLUGIN_ROOT, "engine", "pick-path.ps1"), "-Mode", "workspace", "-InitialDir", dir, "-Title", "Open a workspace",
    ]);
    assert.match(await readFile(join(PLUGIN_ROOT, "engine", "pick-path.ps1"), "utf8"),
      /Diapo PPT Studio Workspace \(\*\.pptstudio\.json\)\|\*\.pptstudio\.json/);
    calls[5].callback(null, '{"canceled":true,"path":null}', "");
    assert.deepEqual(await picking, { canceled: true, path: null });
  } else {
    assert.deepEqual(await picking, {
      canceled: true, path: null, unsupported: true, message: "Native path picker requires Windows",
    });
  }
});

async function pythonFixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "ppt-studio-python-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const data = resolveDataDir();
  const python = await ensurePythonEnv(data);
  const env = buildEngineEnv(data, { PYTHONDONTWRITEBYTECODE: "1" });
  const run = (...args) => spawnSync(python, args, { env, encoding: "utf8", windowsHide: true });
  const template = join(dir, "source.pptx");
  const create = run("-c", [
    "import sys",
    "from pptx import Presentation",
    "from pptx.util import Pt",
    "p = Presentation()",
    "for name in ('Template A', 'Template B'):",
    "    slide = p.slides.add_slide(p.slide_layouts[1])",
    "    slide.shapes.title.text = name",
    "    slide.shapes.title.text_frame.paragraphs[0].runs[0].font.size = Pt(28)",
    "    slide.notes_slide.notes_text_frame.text = name + ' notes'",
    "p.save(sys.argv[1])",
  ].join("\n"), template);
  assert.equal(create.status, 0, create.stderr);
  return { dir, data, run, template };
}

test("runs scaffolded slide modules in numeric order and rebuilds fresh decks through ppt_run_build", async (t) => {
  const { dir, data, template } = await pythonFixture(t);
  const registry = join(dir, "registry");
  const { call, structured } = await connect(t, createStudioServer({ dataDir: data }));
  const modes = [
    { name: "Blank", titles: [["Blank"]] },
    { name: "Template", templatePath: template, titles: [["Template A"], ["Template B"]] },
    { name: "Clone", templatePath: template, pages: [2, 1, 2], titles: [["Template B"], ["Template A"], ["Template B"]] },
  ];

  for (const { name, templatePath, pages, titles } of modes) {
    const projectDir = join(dir, name);
    const { project } = initProject(registry, { projectDir, title: name, templatePath, aspect: "16:10" });
    const deck = join(projectDir, project.deckPath);
    const build = join(projectDir, project.buildScript);
    if (pages) {
      const source = await readFile(build, "utf8");
      await writeFile(build, source.replace('presentation = load_template(root / template["file"])', [
        "from ppt_helpers import clone_template_slides",
        `        clone_template_slides(root / template["file"], ${JSON.stringify(pages)}, staged_deck)`,
        "        presentation = Presentation(str(staged_deck))",
      ].join("\n")));
    }
    const slides = join(projectDir, "src", "slides");
    await writeFile(join(projectDir, "src", "theme.py"), 'LABEL = "Module"\n');
    await writeFile(join(slides, "_ignored.py"), 'raise RuntimeError("Unexpected import")\n');
    const slideModule = (label, expectedCount) => [
      "from ppt_helpers import add_textbox",
      "from theme import LABEL",
      "",
      "def build(presentation, ctx):",
      `    assert len(presentation.slides) == ${expectedCount}`,
      '    assert ctx["root"] / ctx["project"]["paths"]["assetsDir"] == ctx["assets_dir"]',
      '    assert ctx["root"] / ctx["project"]["paths"]["deck"] == ctx["deck"]',
      '    assert ctx["project"]["template"] == ctx["template"]',
      `    add_textbox(presentation.slides[0], 1, 1, 2, 1, "${label} marker", size_pt=12)`,
      "    slide = presentation.slides.add_slide(presentation.slide_layouts[-1])",
      `    add_textbox(slide, 1, 1, 2, 1, LABEL + " ${label}", size_pt=24)`,
      "",
    ].join("\n");
    const secondSlide = join(slides, "S2_upper.PY");
    const fixedTime = new Date("2026-01-01T00:00:00Z");
    await writeFile(join(slides, "s10_later.py"), slideModule("Ten", titles.length + 1));
    await writeFile(secondSlide, slideModule("Two", titles.length));
    await utimes(secondSlide, fixedTime, fixedTime);

    const readBuild = async () => {
      assert.equal((await structured("ppt_run_build", { project_dir: projectDir })).ok, true);
      const content = await inspectDeckShapes(data, deck);
      assert.equal(content.heightIn, 7.5);
      assert.equal(content.widthIn, templatePath ? 10 : 12);
      assert.equal(loadProject(projectDir).project.deckPath, project.deckPath);
      return content.slides.map(({ shapes }) => shapes.map(({ text }) => text).filter(Boolean));
    };
    const expected = (label) => [
      [...titles[0], `${label} marker`, "Ten marker"], ...titles.slice(1), [`Module ${label}`], ["Module Ten"],
    ];
    assert.deepEqual(await readBuild(), expected("Two"));
    assert.deepEqual(await readBuild(), expected("Two"));
    await writeFile(secondSlide, slideModule("New", titles.length));
    await utimes(secondSlide, fixedTime, fixedTime);
    assert.deepEqual(await readBuild(), expected("New"));
    assert.ok(!(await readdir(dirname(build))).includes("__pycache__"));
    assert.ok(!(await readdir(slides)).includes("__pycache__"));

    const previous = await readFile(deck);
    const outputFiles = await readdir(dirname(deck));
    await writeFile(join(slides, "s02_fail.py"), [
      "def build(presentation, ctx):",
      `    assert len(presentation.slides) == ${titles.length}`,
      '    raise RuntimeError("Intentional slide failure")',
    ].join("\n"));
    const failure = await call("ppt_run_build", { project_dir: projectDir });
    assert.equal(failure.isError, true);
    assert.match(failure.content[0].text, /RuntimeError: Intentional slide failure/);
    assert.deepEqual(await readFile(deck), previous);
    assert.deepEqual(await readdir(dirname(deck)), outputFiles);
  }
});

test("clones ordered template pages and fills placeholders with CLI and Python API parity", async (t) => {
  const { dir, run, template } = await pythonFixture(t);
  const cli = join(PLUGIN_ROOT, "engine", "clone-from-template.py");
  const fill = join(dir, "fills.json");
  const cliDeck = join(dir, "cli.pptx");
  const cliPages = "1, 2, 1";
  await writeFile(fill, '\uFEFF{"1":{"0":"First\\nline"},"3":{"0":"Repeat"}}');
  const clone = run(cli, template, "--pages", cliPages, "-o", cliDeck, "--fill", fill);
  assert.equal(clone.status, 0, clone.stderr);
  assert.equal(clone.stdout.trim(), `[OK] Cloned 3 slides in order ${cliPages} -> ${cliDeck}`);

  const api = run("-c", String.raw`
import sys
from pathlib import Path
from zipfile import ZipFile

from engine import clone_template_slides as package_cloner
from engine.ppt_helpers import clone_template_slides as qualified_cloner
from ppt_helpers import clone_template_slides
from ppt_package import NOTES_SLIDE, PRESENTATION, TEMPLATE, TYPES, Package
from pptx import Presentation

assert package_cloner is qualified_cloner
source, cli_deck = map(Path, sys.argv[1:])
dir_path = source.parent
plain = dir_path / "plain.pptx"
assert clone_template_slides(str(source), "1,2,1", str(plain)) == plain
assert [slide.shapes.title.text for slide in Presentation(plain).slides] == ["Template A", "Template B", "Template A"]

def describe(path):
    with ZipFile(path) as archive:
        package = Package(archive, ".pptx")
        assert len(package.slides) == 3
        assert len({slide.part for slide in package.slides}) == 3
    presentation = Presentation(path)
    return [
        (slide.shapes.title.text, slide.notes_slide.notes_text_frame.text,
         slide.shapes.title.text_frame.paragraphs[0].runs[0].font.size.pt)
        for slide in presentation.slides
    ]

fills = {1: {"0": "First\nline"}, "3": {0: "Repeat"}}
filled = dir_path / "nested" / "filled.pptx"
assert clone_template_slides(source, [1, 2, 1], filled, fills) == filled
expected = [("First\nline", "Template A notes", 28), ("Template B", "Template B notes", 28),
            ("Repeat", "Template A notes", 28)]
assert describe(filled) == describe(cli_deck) == expected
assert [slide.shapes.title.text for slide in Presentation(source).slides] == ["Template A", "Template B"]
assert clone_template_slides(source, iter([1, 2, 1]), filled, fills) == filled
assert describe(filled) == expected

potx = dir_path / "source.potx"
dirty = dir_path / "dirty.pptx"
dirty_notes = dir_path / "dirty-notes.pptx"
with ZipFile(source) as archive:
    package = Package(archive, ".pptx")
    types = archive.read(TYPES).replace(PRESENTATION.encode(), TEMPLATE.encode())
    package.write(potx, {TYPES: types})
    package.write(dirty, {package.slides[1].part: b"<invalid"})
    notes = next(part for _, part in package.relationships[package.slides[1].part].values()
                 if part and package.content_type(part) == NOTES_SLIDE)
    package.write(dirty_notes, {notes: b"<invalid"})
assert clone_template_slides(potx, [1, 2, 1], filled, fills) == filled
assert describe(filled) == expected
assert clone_template_slides(dirty, [1, 1, 1], plain) == plain
assert [slide.shapes.title.text for slide in Presentation(plain).slides] == ["Template A"] * 3

original = filled.read_bytes()
try:
    clone_template_slides(dirty, [2], filled)
except ValueError as error:
    assert "Selected template slide 2" in str(error) and "has OPC errors:" in str(error)
    assert filled.read_bytes() == original
else:
    raise AssertionError("Expected a selected dirty slide to fail")

try:
    clone_template_slides(dirty_notes, [2], filled)
except ValueError as error:
    assert "Selected template slide 2 notes" in str(error) and "has OPC errors:" in str(error)
    assert filled.read_bytes() == original
else:
    raise AssertionError("Expected a selected dirty notes slide to fail")

source_bytes = source.read_bytes()
invalid_out = dir_path / "wrong.potx"
for output in (source, invalid_out):
    try:
        clone_template_slides(source, [1], output)
    except ValueError as error:
        assert "Provide a separate .pptx output" in str(error)
    else:
        raise AssertionError("Expected an invalid output destination to fail")
assert source.read_bytes() == source_bytes and not invalid_out.exists()

for pages, invalid_fills in [([0], None), ([1.5], None), ([], None), ([1], {2: {0: "bad"}}),
                            ([1], {1: {99: "absent"}}), ([1], {1: {0: "one", "0": "two"}}),
                            ([1], {1: {0: "one"}, "1": {0: "two"}})]:
    try:
        clone_template_slides(source, pages, filled, invalid_fills)
    except ValueError:
        assert filled.read_bytes() == original
    else:
        raise AssertionError("Expected invalid arguments to fail")
`, template, cliDeck);
  assert.equal(api.status, 0, api.stderr);

  const original = await readFile(cliDeck);
  for (const [pages, message] of [
    ["1,2,", "--pages must list comma-separated page numbers"],
    ["1,3", "--pages contains a number outside 1..2"],
  ]) {
    const failure = run(cli, template, "--pages", pages, "-o", cliDeck, "--fill", fill);
    assert.equal(failure.status, 1);
    assert.equal(failure.stderr.trim(), `[FAIL] ${message}`);
    assert.deepEqual(await readFile(cliDeck), original);
  }
  const dirty = run(cli, join(dir, "dirty.pptx"), "--pages", "2", "-o", cliDeck);
  assert.equal(dirty.status, 1);
  assert.match(dirty.stderr, /^\[FAIL\] Selected template slide 2 .* has OPC errors:/);
  assert.deepEqual(await readFile(cliDeck), original);
  const notes = run(cli, join(dir, "dirty-notes.pptx"), "--pages", "2", "-o", cliDeck);
  assert.equal(notes.status, 1);
  assert.match(notes.stderr, /^\[FAIL\] Selected template slide 2 notes .* has OPC errors:/);
  assert.deepEqual(await readFile(cliDeck), original);
});

test("exports geometry for horizontal and vertical PowerPoint connectors", async (t) => {
  const python = findVenvPython() || (process.platform === "win32" ? "python" : "python3");
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" };
  const probe = spawnSync(python, ["-c", "import pptx, defusedxml"], { env, windowsHide: true });
  if (probe.status !== 0) return t.skip("PPT Studio Python dependencies are unavailable");
  const dir = await mkdtemp(join(tmpdir(), "ppt-studio-line-geometry-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const deck = join(dir, "lines.pptx");
  const create = spawnSync(python, ["-c", [
    "import sys",
    "from pptx import Presentation",
    "from pptx.enum.shapes import MSO_CONNECTOR",
    "from pptx.util import Inches",
    "p = Presentation()",
    "s = p.slides.add_slide(p.slide_layouts[6])",
    "s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(1), Inches(2), Inches(4), Inches(2))",
    "s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(5), Inches(2), Inches(5), Inches(4))",
    "p.save(sys.argv[1])",
  ].join("\n"), deck], { env, encoding: "utf8", windowsHide: true });
  assert.equal(create.status, 0, create.stderr);
  const inspect = spawnSync(python, [join(PLUGIN_ROOT, "engine", "inspect-deck-shapes.py"), deck], {
    env, encoding: "utf8", windowsHide: true,
  });
  assert.equal(inspect.status, 0, inspect.stderr);
  assert.deepEqual(JSON.parse(inspect.stdout).slides[0].shapes.map((shape) =>
    [shape.type, shape.leftIn, shape.topIn, shape.widthIn, shape.heightIn]), [
    ["LINE", 1, 2, 3, 0], ["LINE", 5, 2, 0, 2],
  ]);
});

test("the configured server bundle runs standalone without node_modules", async (t) => {
  const config = JSON.parse(await readFile(join(PLUGIN_ROOT, "mcp_config.json"), "utf8"));
  assert.equal(config.mcpServers.studio.args[0], "${PLUGIN_ROOT}/dist/server.mjs");
  const root = await mkdtemp(join(tmpdir(), "ppt-studio-server-bundle-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const entrypoint = join(root, "dist", "server.mjs");
  await buildServer(entrypoint);
  const html = "<html>Bundled Studio</html>";
  await writeFile(join(root, "dist", "studio-ui.html"), html);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entrypoint] });
  const client = new Client({ name: "standalone-bundle-test", version: "1.0.0" });
  try {
    await client.connect(transport);
    assert.ok((await client.listTools()).tools.some(({ name }) => name === "ui_pick_path"));
    assert.equal((await client.readResource({ uri: resourceUri })).contents[0].text, html);
  } finally {
    await client.close();
  }
});

test("rejects malformed tool input before calling the backend", async (t) => {
  const { call, calls } = await fixture(t);
  const invalid = [
    ["ppt_open_studio", { slide_number: 0 }],
    ["ppt_doctor", { auto_setup: "true" }],
    ["ppt_project_init", { project_dir: "" }],
    ["ppt_project_init", { aspect: "5:4" }],
    ["ppt_project_context", { project_dir: 3 }],
    ["ppt_inspect_template", { template_path: "template.potx", com_timeout: -1 }],
    ["ppt_clone_template", { template_path: "template.potx", pages: [0], out_path: "deck.pptx" }],
    ["ppt_render_graphic", { input_html: "file.html", out_png: "out.png", width: 63 }],
    ["ppt_add_morph", { input_pptx: "deck.pptx", option: "bad" }],
    ["ppt_run_build", { script_path: "run.py" }],
    ["ppt_verify_deck", { deck_path: "deck.pptx", slides: "2,garbage" }],
    ["ppt_snapshot_create", { project_dir: projectDir, milestone: "false" }],
    ["ppt_snapshot_restore", { project_dir: projectDir }],
    ["ppt_annotation_resolve", { project_dir: projectDir, annotation_ids: [] }],
    ["ui_list_projects", { unexpected: true }],
    ["ui_open_workspace", { workspace_file: "" }],
    ["ui_create_project", { title: "Missing path" }],
    ["ui_create_project", { project_dir: projectDir, title: " " }],
    ["ui_create_project", { project_dir: projectDir, title: "Valid title", aspect: "5:4" }],
    ["ui_pick_path", { mode: "pdf" }],
    ["ui_get_project_state", { snapshot_id: 4 }],
    ["ui_get_slide_image", { project_dir: projectDir, slide_number: 1.5 }],
    ["ui_get_slide_shapes", { project_dir: projectDir, slide_number: -1 }],
    ["ui_save_annotation", { project_dir: projectDir, annotation: {
      slideNumber: 1, kind: "highlight", xIn: 1, yIn: 1, comment: "Invalid kind",
    } }],
    ["ui_delete_annotation", { project_dir: projectDir }],
    ["ui_set_slide_approval", { project_dir: projectDir, slide_number: 1 }],
    ["ui_create_snapshot", { milestone: true }],
    ["ui_toggle_milestone", { project_dir: projectDir, snapshot_id: "snap-0001" }],
    ["ui_restore_snapshot", { project_dir: projectDir, snapshot_id: "" }],
    ["ui_verify_slides", { project_dir: projectDir, width: 4097 }],
    ["ui_register_project", { project_dir: "" }],
    ["ui_get_settings", { extra: true }],
    ["ui_save_settings", { theme: "sepia" }],
    ["ui_save_settings", { language: "ja" }],
    ["ui_save_settings", { defaultAspect: "16:10" }],
    ["ui_save_settings", { defaultProjectsDir: 42 }],
    ["ui_save_settings", { retentionCount: 0 }],
    ["ui_save_settings", { retentionCount: 51 }],
    ["ui_save_settings", { verifyWidth: 639 }],
    ["ui_save_settings", { verifyWidth: 3841 }],
    ["ui_save_settings", { project_dir: "" }],
    ["ui_save_settings", { unexpected: true }],
    ["ui_run_doctor", { auto_setup: "yes" }],
    ["ui_run_doctor", { extra: 1 }],
  ];
  for (const [name, args] of invalid) {
    const result = await call(name, args);
    assert.equal(result.isError, true, name);
    assert.match(result.content[0].text, /Invalid arguments/, name);
  }
  const conflicting = await call("ppt_add_morph", { input_pptx: "deck.pptx", out_pptx: "another.pptx", in_place: true });
  assert.equal(conflicting.isError, true);
  assert.match(conflicting.content[0].text, /Choose either/);
  assert.deepEqual(calls, []);
});
