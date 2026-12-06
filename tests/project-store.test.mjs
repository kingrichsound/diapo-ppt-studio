import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, statSync,
  symlinkSync, unlinkSync, utimesSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import * as store from "../src/project-store.mjs";

const {
  createSnapshot, deleteAnnotation, getProjectContext, getRecentGitLog, initProject, listPreviewSlides,
  listProjects, loadProject, openWorkspace, readSettings, readSlideImageDataUrl, registerProject,
  resolveAnnotations, restoreSnapshot, saveSettings, setSlideApproval, toggleMilestone, updateProject,
  upsertAnnotation,
} = store;

const gitAvailable = spawnSync("git", ["--version"], { windowsHide: true }).status === 0;
const gitEnv = Object.fromEntries(
  ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM"].map((key) => [key, process.env[key]]),
);
let gitConfigDir;

before(() => {
  gitConfigDir = mkdtempSync(join(tmpdir(), "ppt-studio-git-test-"));
  process.env.GIT_CONFIG_GLOBAL = join(gitConfigDir, "gitconfig");
  process.env.GIT_CONFIG_NOSYSTEM = "1";
});

after(() => {
  for (const [key, value] of Object.entries(gitEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(gitConfigDir, { recursive: true, force: true });
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "ppt-studio-store-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, dataDir: join(root, "data"), projectDir: join(root, "Quarterly Review") };
}

function put(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function text(path) {
  return readFileSync(path, "utf8");
}

function git(dir, ...args) {
  const result = spawnSync("git", args, { cwd: dir, encoding: "utf8", windowsHide: true });
  assert.equal(result.status, 0, String(result.error ?? result.stderr));
  return result.stdout.trim();
}

function hash(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function imageUrl(bytes) {
  return "data:image/png;base64," + Buffer.from(bytes).toString("base64");
}

function snapshotPath(projectDir, ...parts) {
  return join(projectDir, ".ppt-studio", "snapshots", ...parts);
}

test("initializes a v2 workspace and tracks its text files idempotently", (t) => {
  const { dataDir, projectDir, root } = fixture(t);
  assert.equal(registerProject, openWorkspace);
  assert.deepEqual(listProjects(dataDir), { activeProjectDir: null, activeWorkspaceFile: null, projects: [] });
  assert.equal(getProjectContext(dataDir).project, null);
  const templatePath = join(root, "template.POTX");
  const bytes = Buffer.from([0, 1, 173, 235, 255]);
  put(templatePath, bytes);
  const { project, gitCommit } = initProject(dataDir, { projectDir, templatePath, aspect: "4:3" });
  const workspaceFile = join(projectDir, "quarterly-review.pptstudio.json");
  const localTemplate = join(projectDir, "template", "template.POTX");
  const raw = JSON.parse(text(workspaceFile));
  assert.deepEqual(raw, {
    schemaVersion: 2,
    id: "quarterly-review",
    title: "Quarterly Review",
    aspect: "4:3",
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    paths: {
      brief: "brief.md", outline: "outline.md", buildScript: "src/build.py", diagramsDir: "src/diagrams",
      assetsDir: "assets", deck: "output/quarterly-review.pptx", previewDir: "output/preview/quarterly-review-pptx",
      annotations: ".ppt-studio/annotations.json", snapshotsDir: ".ppt-studio/snapshots",
    },
    template: {
      file: "template/template.POTX", mapFile: "template/template-potx.template-map.json",
      originPath: templatePath, sha256: hash(bytes), copiedAt: project.template.copiedAt,
    },
    review: { approvedSlides: [], activeSnapshotId: null, previewStale: false, retentionCount: 5 },
    relay: { stage: "drafting", handoffNote: "" },
  });
  assert.deepEqual(project, {
    ...raw,
    projectDir, workspaceFile, templatePath: localTemplate,
    deckPath: "output/quarterly-review.pptx",
    previewDir: "output/preview/quarterly-review-pptx",
    previewStale: false,
    buildScript: "src/build.py",
    approvedSlides: [],
    handoffNote: "",
    activeSnapshotId: null,
    stage: "drafting",
  });
  assert.ok(Date.parse(project.createdAt));
  assert.ok(Date.parse(project.template.copiedAt));
  for (const name of ["src/slides", "src/diagrams", "assets", "output/preview", "template/preview", ".ppt-studio/snapshots/decks", ".ppt-studio/snapshots/blobs"]) {
    assert.ok(statSync(join(projectDir, name)).isDirectory(), name);
  }
  rmSync(templatePath);
  assert.deepEqual(readFileSync(localTemplate), bytes);
  const buildScript = text(join(projectDir, project.buildScript));
  const coverPath = join(projectDir, "src", "slides", "s01_cover.py");
  assert.match(text(coverPath), /from ppt_helpers import add_textbox/);
  assert.match(text(coverPath), /def build\(presentation, ctx\):/);
  assert.match(buildScript, /slide_width = Inches\(10\)/);
  assert.match(buildScript, /load_template\(root \/ template\["file"\]\)/);
  assert.doesNotMatch(buildScript, /originPath/);
  assert.deepEqual(loadProject(workspaceFile), {
    project,
    annotations: { version: 1, items: [] },
    history: { version: 1, retentionCount: 5, snapshots: [] },
  });
  if (gitAvailable) {
    assert.match(gitCommit, /^[a-f0-9]{40,64}$/);
    assert.equal(git(projectDir, "config", "--local", "--get", "user.name"), "PPT Studio");
    assert.equal(git(projectDir, "config", "--local", "--get", "user.email"), "ppt-studio@localhost");
    assert.deepEqual(git(projectDir, "ls-files").split(/\r?\n/), [
      ".gitignore", ".ppt-studio/annotations.json", "brief.md", "outline.md", "quarterly-review.pptstudio.json", "src/build.py",
      "src/slides/s01_cover.py",
    ]);
    assert.equal(getRecentGitLog(projectDir, 1)[0].hash, gitCommit);
    assert.equal(getRecentGitLog(projectDir, 1)[0].message, "Initialize PPT Studio project");
    assert.deepEqual(getRecentGitLog(projectDir, 0), []);
    assert.ok(Date.parse(getRecentGitLog(projectDir)[0].date));
  } else {
    assert.equal(gitCommit, null);
  }
  put(join(projectDir, "brief.md"), "Existing brief");
  put(coverPath, "# Existing cover module\n");
  const repeated = initProject(dataDir, { projectDir, title: "Replacement" });
  assert.equal(repeated.project.id, project.id);
  assert.equal(repeated.project.title, project.title);
  assert.equal(repeated.gitCommit, gitCommit);
  assert.equal(text(join(projectDir, "brief.md")), "Existing brief");
  assert.equal(text(coverPath), "# Existing cover module\n");
  assert.deepEqual(listProjects(dataDir), {
    activeProjectDir: projectDir,
    activeWorkspaceFile: workspaceFile,
    projects: [{ projectDir, workspaceFile, title: project.title, updatedAt: project.updatedAt }],
  });
});

test("opens a moved workspace by filename and requires a unique anchor when opening a directory", (t) => {
  const { dataDir, projectDir, root } = fixture(t);
  const legacyDir = join(root, "Legacy");
  put(join(legacyDir, "ppt-studio.json"), '{"version":1}');
  for (const path of [legacyDir, projectDir, join(legacyDir, "missing.pptstudio.json")]) {
    assert.throws(() => openWorkspace(dataDir, path), /新建工程/);
  }
  const source = join(root, "base.pptx");
  put(source, "original template");
  const first = initProject(dataDir, { projectDir, templatePath: source }).project;
  rmSync(source);
  const second = initProject(dataDir, { projectDir: join(root, "Other") }).project;
  assert.equal(second.templatePath, "");
  assert.equal(openWorkspace(dataDir, projectDir, { setActive: false }).id, first.id);
  assert.equal(getProjectContext(dataDir).project.id, second.id);
  const updated = updateProject(dataDir, projectDir, {
    title: "Renamed", handoffNote: "Edit the opening", stage: "iterating", id: "cannot-replace",
    deckPath: join(projectDir, "output", "new.pptx"),
  });
  assert.equal(updated.id, first.id);
  assert.equal(updated.deckPath, "output/new.pptx");
  const annotation = upsertAnnotation(first.workspaceFile, { slideNumber: 1, comment: "Review after move" });
  put(join(projectDir, updated.deckPath), "before moving");
  put(join(projectDir, updated.previewDir, "slide-1.png"), "preview");
  const snapshot = createSnapshot(dataDir, first.workspaceFile);
  assert.throws(() => updateProject(dataDir, first.workspaceFile, { deckPath: join(root, "outside.pptx") }), /inside the workspace/);
  const config = text(first.workspaceFile);
  const movedDir = join(root, "Moved");
  renameSync(projectDir, movedDir);
  const movedFile = join(movedDir, "quarterly-review.pptstudio.json");
  const moved = openWorkspace(dataDir, movedFile);
  assert.equal(text(movedFile), config);
  assert.equal(moved.projectDir, movedDir);
  assert.equal(moved.workspaceFile, movedFile);
  assert.equal(moved.templatePath, join(movedDir, "template", "base.pptx"));
  assert.equal(text(moved.templatePath), "original template");
  assert.equal(getProjectContext(dataDir).project.handoffNote, "Edit the opening");
  assert.equal(getProjectContext(dataDir).project.stage, "iterating");
  assert.deepEqual(getProjectContext(dataDir).openAnnotations, [annotation]);
  put(join(movedDir, moved.deckPath), "after moving");
  assert.equal(restoreSnapshot(dataDir, movedFile, snapshot.id).restoredDeck, true);
  assert.equal(text(join(movedDir, moved.deckPath)), "before moving");
  assert.equal(readSlideImageDataUrl(movedFile, { slideNumber: 1, snapshotId: snapshot.id }).sha256, hash("preview"));
  assert.equal(listProjects(dataDir).activeWorkspaceFile, movedFile);
  assert.deepEqual(listProjects(dataDir).projects.map((entry) => entry.workspaceFile), [movedFile, second.workspaceFile]);
  const registry = JSON.parse(text(join(dataDir, "projects-registry.json")));
  assert.equal(registry.version, 2);
  assert.equal(registry.activeWorkspaceFile, movedFile);

  put(join(movedDir, "another.pptstudio.json"), config);
  assert.throws(() => openWorkspace(dataDir, movedDir), /Multiple.*Select a workspace file/);
  assert.equal(openWorkspace(dataDir, movedFile).id, first.id);
});

test("retains an existing Git repository, preserves custom ignore rules and honors configured identity", {
  skip: !gitAvailable,
}, (t) => {
  const { root, dataDir, projectDir } = fixture(t);
  put(join(projectDir, ".gitignore"), "custom.cache\n!output/*.pptx\n");
  git(projectDir, "init");
  git(projectDir, "config", "--local", "user.name", "Existing Owner");
  git(projectDir, "config", "--local", "user.email", "owner@example.org");
  git(projectDir, "add", ".gitignore");
  git(projectDir, "commit", "-m", "Existing commit");
  const previous = git(projectDir, "rev-parse", "HEAD");
  const initialized = initProject(dataDir, { projectDir });
  assert.equal(git(projectDir, "rev-parse", initialized.gitCommit + "^"), previous);
  assert.equal(git(projectDir, "config", "--local", "--get", "user.name"), "Existing Owner");
  assert.match(text(join(projectDir, ".gitignore")), /^custom\.cache/);
  for (const path of [
    "output/deck.pptx", "output/preview/deck-pptx/slide-1.png",
    ".ppt-studio/snapshots/history.json", "template/base.pptx", "template/base.POTX",
    "template/preview/base-pptx/slide-1.png", "src/__pycache__/build.pyc", ".cache/data",
  ]) {
    put(join(projectDir, path), "ignored");
    assert.equal(git(projectDir, "check-ignore", path), path);
  }
  const other = join(root, "Other");
  put(process.env.GIT_CONFIG_GLOBAL, "[user]\n  name = Global Owner\n  email = global@example.org\n");
  t.after(() => rmSync(process.env.GIT_CONFIG_GLOBAL, { force: true }));
  assert.ok(initProject(dataDir, { projectDir: other }).gitCommit);
  assert.equal(git(other, "log", "-1", "--format=%an <%ae>"), "Global Owner <global@example.org>");
  assert.doesNotMatch(text(join(other, ".git", "config")), /\[user\]/);
});

test("persists annotations, resolution notes and numerically sorted slide approvals", (t) => {
  const { dataDir, projectDir } = fixture(t);
  initProject(dataDir, { projectDir });
  const pin = upsertAnnotation(projectDir, { slideNumber: 3, kind: "pin", xIn: 1.5, yIn: 2, comment: "Move it" });
  assert.match(pin.id, /^ann-/);
  assert.deepEqual(pin, {
    id: pin.id, slideNumber: 3, kind: "pin", xIn: 1.5, yIn: 2, wIn: 0, hIn: 0,
    shapeIndex: null, shapeName: null, comment: "Move it", status: "open", resolutionNote: "",
    createdAt: pin.createdAt, updatedAt: pin.updatedAt,
  });
  const box = upsertAnnotation(projectDir, {
    slideNumber: 2, kind: "box", xIn: 1, yIn: 2, wIn: 3, hIn: 4, comment: "Edit text",
  });
  const shape = upsertAnnotation(projectDir, {
    slideNumber: 2, kind: "shape", xIn: 1, yIn: 2, shapeIndex: 0, shapeName: "Header", comment: "Edit heading",
  });
  assert.equal(shape.shapeIndex, 0);
  const edited = upsertAnnotation(projectDir, { id: pin.id, comment: "Align to grid", createdAt: "ignored" });
  assert.equal(edited.createdAt, pin.createdAt);
  assert.equal(edited.xIn, 1.5);
  assert.equal(edited.comment, "Align to grid");
  assert.deepEqual(resolveAnnotations(projectDir, ["missing"]), []);
  const resolved = resolveAnnotations(projectDir, [pin.id, shape.id, shape.id], "Updated layout");
  assert.deepEqual(resolved.map(({ id }) => id), [pin.id, shape.id]);
  assert.ok(resolved.every(({ status, resolutionNote }) => status === "resolved" && resolutionNote === "Updated layout"));
  assert.deepEqual(getProjectContext(dataDir).openAnnotations, [box]);
  assert.equal(getProjectContext(dataDir).resolvedCount, 2);
  assert.deepEqual(deleteAnnotation(projectDir, box.id), { deleted: true });
  assert.deepEqual(deleteAnnotation(projectDir, box.id), { deleted: false });
  assert.deepEqual(loadProject(projectDir).annotations, { version: 1, items: resolved });

  assert.deepEqual(setSlideApproval(projectDir, 10, true), [10]);
  assert.deepEqual(setSlideApproval(projectDir, 2, true), [2, 10]);
  assert.deepEqual(setSlideApproval(projectDir, 2, true), [2, 10]);
  assert.deepEqual(setSlideApproval(projectDir, 10, false), [2]);
  assert.deepEqual(loadProject(projectDir).project.approvedSlides, [2]);
  assert.throws(() => setSlideApproval(projectDir, 0, true), RangeError);
  assert.deepEqual(readdirSync(projectDir).filter((name) => name.endsWith(".tmp")), []);
});

test("hashes snapshot bytes, reuses identical blobs and detects changed, added and deleted slides", (t) => {
  const { dataDir, projectDir } = fixture(t);
  const { project } = initProject(dataDir, { projectDir });
  const preview = join(projectDir, project.previewDir);
  const manifest = join(preview, ".agy-ppt-preview");
  const deck = join(projectDir, project.deckPath);
  const a = "slide A";
  const b = "slide B";
  const c = "slide C";
  put(deck, "Deck one");
  put(join(preview, "slide-001.png"), a);
  put(join(preview, "slide-010.png"), a);
  put(join(preview, "contact-sheet.jpg"), "contact sheet");
  put(manifest, JSON.stringify({
    version: 2, files: {
      "slide-001.png": hash(a), "slide-010.png": hash(a), "contact-sheet.jpg": hash("contact sheet"),
    },
  }));
  const first = createSnapshot(dataDir, projectDir, { note: "Baseline" });
  assert.deepEqual(first, {
    id: "snap-0001", createdAt: first.createdAt, note: "Baseline", milestone: false, gitCommit: first.gitCommit,
    slideCount: 2, deckPath: project.deckPath, deckFile: "snap-0001.pptx",
    slides: { 1: hash(a), 10: hash(a) }, changedSlides: [1, 10],
  });
  assert.equal(text(snapshotPath(projectDir, "decks", first.deckFile)), "Deck one");
  const aBlob = snapshotPath(projectDir, "blobs", hash(a) + ".png");
  utimesSync(aBlob, new Date(0), new Date(0));
  assert.equal(statSync(aBlob).mtimeMs, 0);
  assert.deepEqual(listPreviewSlides(projectDir), [
    { slideNumber: 1, filename: "slide-001.png", sha256: hash(a), exists: true },
    { slideNumber: 10, filename: "slide-010.png", sha256: hash(a), exists: true },
  ]);

  const cached = createSnapshot(dataDir, projectDir);
  assert.deepEqual(cached.changedSlides, []);
  assert.equal(statSync(aBlob).mtimeMs, 0);
  assert.deepEqual(readdirSync(snapshotPath(projectDir, "blobs")), [hash(a) + ".png"]);

  rmSync(join(preview, "slide-001.png"));
  put(join(preview, "slide-010.png"), b);
  // Simulate a tool that edits in place and preserves an mtime older than the manifest.
  utimesSync(join(preview, "slide-010.png"), new Date(0), new Date(0));
  assert.equal(listPreviewSlides(projectDir)[0].sha256, hash(a));
  put(join(preview, "slide-002.png"), c);
  const changed = createSnapshot(dataDir, projectDir);
  assert.deepEqual(changed.changedSlides, [1, 2, 10]);
  assert.deepEqual(changed.slides, { 2: hash(c), 10: hash(b) });
  assert.deepEqual(readFileSync(snapshotPath(projectDir, "blobs", hash(b) + ".png")), Buffer.from(b));
  assert.equal(changed.slideCount, 2);
  assert.equal(statSync(aBlob).mtimeMs, 0);
  assert.deepEqual(readdirSync(snapshotPath(projectDir, "blobs")).sort(), [a, b, c].map((bytes) => hash(bytes) + ".png").sort());

  put(manifest, "AGY PPT Studio preview v1\n");
  assert.deepEqual(createSnapshot(dataDir, projectDir).changedSlides, []);
  put(manifest, JSON.stringify({ version: 2, files: { "slide-010.png": "invalid" } }));
  assert.equal(listPreviewSlides(projectDir)[1].sha256, hash(b));

  assert.deepEqual(readSlideImageDataUrl(projectDir, { slideNumber: 10 }), {
    slideNumber: 10, snapshotId: null, mimeType: "image/png", dataUrl: imageUrl(b), sha256: hash(b),
  });
  assert.deepEqual(readSlideImageDataUrl(projectDir, { slideNumber: 1, snapshotId: first.id }), {
    slideNumber: 1, snapshotId: first.id, mimeType: "image/png", dataUrl: imageUrl(a), sha256: hash(a),
  });
  assert.deepEqual(readSlideImageDataUrl(projectDir, { slideNumber: 1 }), {
    slideNumber: 1, snapshotId: null, mimeType: "image/png", dataUrl: null, sha256: null,
  });
  assert.deepEqual(listPreviewSlides(projectDir, first.id), [1, 10].map((slideNumber) => ({
    slideNumber, filename: hash(a) + ".png", sha256: hash(a), exists: true,
  })));
  rmSync(aBlob);
  assert.equal(listPreviewSlides(projectDir, first.id)[0].exists, false);
  assert.equal(readSlideImageDataUrl(projectDir, { slideNumber: 1, snapshotId: first.id }).dataUrl, null);
  assert.equal(getProjectContext(dataDir).snapshotsCount, 4);
  assert.equal(getProjectContext(dataDir).latestSnapshot.id, "snap-0004");
});

test("rolls the default and overridden retention windows while preserving milestone decks and metadata", (t) => {
  const { dataDir, projectDir } = fixture(t);
  const { project } = initProject(dataDir, { projectDir });
  const deck = join(projectDir, project.deckPath);
  put(deck, "Deck");
  for (let number = 1; number <= 7; number += 1) {
    createSnapshot(dataDir, projectDir, { milestone: number === 2 });
  }
  const deckDir = snapshotPath(projectDir, "decks");
  assert.deepEqual(readdirSync(deckDir), [
    "snap-0002.pptx", "snap-0003.pptx", "snap-0004.pptx",
    "snap-0005.pptx", "snap-0006.pptx", "snap-0007.pptx",
  ]);
  assert.equal(loadProject(projectDir).history.snapshots[0].deckFile, null);
  assert.equal(toggleMilestone(projectDir, "snap-0003", true, "Approved delivery").note, "Approved delivery");
  const newest = createSnapshot(dataDir, projectDir, { retentionCount: 2 });
  assert.equal(newest.id, "snap-0008");
  assert.deepEqual(readdirSync(deckDir), ["snap-0002.pptx", "snap-0003.pptx", "snap-0007.pptx", "snap-0008.pptx"]);
  assert.equal(toggleMilestone(projectDir, "snap-0002", false).deckFile, null);
  assert.deepEqual(readdirSync(deckDir), ["snap-0003.pptx", "snap-0007.pptx", "snap-0008.pptx"]);
  const noDeck = createSnapshot(dataDir, projectDir, { retentionCount: 0 });
  assert.equal(noDeck.deckFile, null);
  assert.deepEqual(readdirSync(deckDir), ["snap-0003.pptx"]);
  assert.equal(loadProject(projectDir).history.retentionCount, 0);
  assert.equal(loadProject(projectDir).project.review.retentionCount, 0);
  assert.equal(loadProject(projectDir).history.snapshots.length, 9);
  assert.equal(restoreSnapshot(dataDir, projectDir, noDeck.id).restoredDeck, false);
  assert.throws(() => createSnapshot(dataDir, projectDir, { retentionCount: -1, allowStale: true }), RangeError);
  assert.throws(() => toggleMilestone(projectDir, "unknown", true), /Unknown snapshot/);
});

test("captures alternate artifact locations and restores the deck and Git sources only", {
  skip: !gitAvailable,
}, (t) => {
  const { dataDir, projectDir, root } = fixture(t);
  const templateSource = join(root, "sample.pptx");
  put(templateSource, "original template");
  const { project } = initProject(dataDir, { projectDir, templatePath: templateSource });
  const templateMap = join(projectDir, project.template.mapFile);
  put(templateMap, "First map");
  const deck = join(projectDir, "output", "alternate.pptx");
  const preview = join(projectDir, "output", "preview", "alternate-pptx");
  const build = join(projectDir, "src", "build.py");
  const cover = join(projectDir, "src", "slides", "s01_cover.py");
  const trackedSlide = join(projectDir, "src", "slides", "s2_intro.py");
  const untrackedSlides = ["s05_extra.py", "S06_Extra.PY"].map((name) => join(projectDir, "src", "slides", name));
  const helperFiles = ["_helper.py", "__init__.py"].map((name) => join(projectDir, "src", "slides", name));
  const ignoredSlide = join(projectDir, "src", "slides", "s07_ignored.py");
  const slideReadme = join(projectDir, "src", "slides", "draft.md");
  const oldSource = join(projectDir, "src", "old.py");
  const newSource = join(projectDir, "src", "new.py");
  const brief = join(projectDir, "brief.md");
  const outline = join(projectDir, "outline.md");
  put(deck, "First deck");
  put(join(preview, "slide-01.png"), "First preview");
  put(build, "# First build\n");
  put(cover, "# First cover\n");
  put(oldSource, "# Old source\n");
  put(brief, "First brief\n");
  put(outline, "First outline\n");
  const first = createSnapshot(dataDir, projectDir, { deckPath: deck, previewDir: "output/preview/alternate-pptx", note: "First revision" });
  assert.equal(loadProject(projectDir).project.deckPath, "output/alternate.pptx");
  assert.equal(loadProject(projectDir).project.previewDir, "output/preview/alternate-pptx");
  assert.equal(readSlideImageDataUrl(projectDir, { slideNumber: 1 }).dataUrl, imageUrl("First preview"));
  assert.equal(createSnapshot(dataDir, projectDir).gitCommit, first.gitCommit);
  assert.equal(git(projectDir, "show", first.gitCommit + ":src/build.py"), "# First build");
  assert.equal(git(projectDir, "show", first.gitCommit + ":src/slides/s01_cover.py"), "# First cover");
  assert.equal(git(projectDir, "show", first.gitCommit + ":" + project.template.mapFile), "First map");

  put(deck, "Second deck");
  put(build, "# Second build\n");
  put(cover, "# Second cover\n");
  put(trackedSlide, "# Second slide\n");
  put(newSource, "# New source\n");
  git(projectDir, "rm", "--", "src/old.py", "outline.md");
  put(brief, "Second brief\n");
  put(join(projectDir, "unrelated.txt"), "keep staged");
  git(projectDir, "add", "unrelated.txt");
  const annotation = upsertAnnotation(projectDir, { slideNumber: 1, comment: "Keep this annotation" });
  put(project.templatePath, "Edited template");
  put(templateMap, "Second map");
  const second = createSnapshot(dataDir, projectDir, { note: "Second revision" });
  assert.notEqual(second.gitCommit, first.gitCommit);
  assert.deepEqual(getRecentGitLog(projectDir, 2).map(({ message }) => message), ["Second revision", "First revision"]);
  assert.equal(git(projectDir, "diff", "--cached", "--name-only"), "unrelated.txt");
  assert.equal(git(projectDir, "ls-tree", "--name-only", second.gitCommit, "outline.md"), "");
  assert.equal(git(projectDir, "ls-tree", "--name-only", second.gitCommit, "src/old.py"), "");
  assert.match(git(projectDir, "show", second.gitCommit + ":.ppt-studio/annotations.json"), /Keep this annotation/);
  assert.equal(git(projectDir, "show", second.gitCommit + ":src/slides/s2_intro.py"), "# Second slide");
  for (const path of untrackedSlides) put(path, "# Unsnapshotted slide\n");
  for (const path of helperFiles) put(path, "# Local helper\n");
  put(join(projectDir, ".git", "info", "exclude"), "src/slides/s07_ignored.py\n");
  put(ignoredSlide, "# Ignored slide\n");
  put(slideReadme, "Unsnapshotted notes\n");

  assert.deepEqual(restoreSnapshot(dataDir, projectDir, first.id), {
    restoredDeck: true, restoredSources: true, gitCommit: first.gitCommit, snapshot: first, previewStale: true,
  });
  assert.equal(text(deck), "First deck");
  assert.match(text(build), /First build/);
  assert.equal(text(cover), "# First cover\n");
  assert.ok(!existsSync(trackedSlide));
  for (const path of untrackedSlides) assert.ok(!existsSync(path));
  for (const path of helperFiles) assert.equal(text(path), "# Local helper\n");
  assert.equal(text(ignoredSlide), "# Ignored slide\n");
  assert.equal(text(slideReadme), "Unsnapshotted notes\n");
  assert.equal(text(brief), "First brief\n");
  assert.equal(text(outline), "First outline\n");
  assert.ok(existsSync(oldSource));
  assert.ok(!existsSync(newSource));
  assert.deepEqual(loadProject(projectDir).annotations.items, [annotation]);
  assert.equal(text(project.templatePath), "Edited template");
  assert.equal(text(templateMap), "Second map");
  assert.equal(loadProject(projectDir).project.activeSnapshotId, first.id);
  assert.equal(loadProject(projectDir).project.previewStale, true);
  assert.throws(() => createSnapshot(dataDir, projectDir), /stale.*full visual verification/i);
  assert.equal(getProjectContext(dataDir).latestSnapshot.id, second.id);
  assert.equal(readSlideImageDataUrl(projectDir, { slideNumber: 1, snapshotId: first.id }).dataUrl, imageUrl("First preview"));
  assert.equal(text(snapshotPath(projectDir, "decks", second.deckFile)), "Second deck");
  assert.match(git(projectDir, "diff", "--cached", "--name-only"), /unrelated\.txt/);

  restoreSnapshot(dataDir, projectDir, second.id);
  assert.equal(text(deck), "Second deck");
  assert.equal(text(cover), "# Second cover\n");
  assert.equal(text(trackedSlide), "# Second slide\n");
  assert.ok(existsSync(newSource));
  assert.ok(!existsSync(outline));
  assert.ok(!existsSync(oldSource));

  for (const protectedPath of [".ppt-studio/annotations.json", ".ppt-studio/snapshots/decks/snap-0002.pptx", project.template.file]) {
    updateProject(dataDir, projectDir, { deckPath: protectedPath });
    assert.throws(() => restoreSnapshot(dataDir, projectDir, first.id, { forceTarget: true }), /Invalid snapshot restore destination/);
  }
  assert.deepEqual(loadProject(projectDir).annotations.items, [annotation]);
  assert.equal(text(snapshotPath(projectDir, "decks", second.deckFile)), "Second deck");
});

test("refuses to restore through a linked src or slides directory", { skip: !gitAvailable }, (t) => {
  const { dataDir, projectDir, root } = fixture(t);
  const { project } = initProject(dataDir, { projectDir });
  const deck = join(projectDir, project.deckPath);
  put(deck, "Snapshot deck");
  const snapshot = createSnapshot(dataDir, projectDir);
  put(deck, "Current deck");

  const outside = join(root, "outside");
  const src = join(projectDir, "src");
  const slides = join(src, "slides");
  for (const [link, extra] of [[slides, "s05_extra.py"], [src, "slides/s06_extra.py"]]) {
    const targetFile = join(outside, extra);
    const backup = join(root, "backup");
    put(targetFile, "# Outside the workspace\n");
    renameSync(link, backup);
    symlinkSync(outside, link, process.platform === "win32" ? "junction" : "dir");
    assert.throws(() => restoreSnapshot(dataDir, projectDir, snapshot.id), /Invalid snapshot restore source directory/);
    assert.equal(text(targetFile), "# Outside the workspace\n");
    assert.equal(text(deck), "Current deck");
    assert.equal(loadProject(projectDir).project.activeSnapshotId, snapshot.id);
    unlinkSync(link);
    renameSync(backup, link);
  }
});

test("checks the saved deck target and leaves sources alone when deck replacement fails", { skip: !gitAvailable }, (t) => {
  const { dataDir, projectDir } = fixture(t);
  const { project } = initProject(dataDir, { projectDir });
  const original = join(projectDir, project.deckPath);
  const target = join(projectDir, "output", "alternate.pptx");
  const outline = join(projectDir, "outline.md");
  put(original, "Original deck");
  put(outline, "Original source");
  const snapshot = createSnapshot(dataDir, projectDir);
  put(original, "Changed original deck");
  put(outline, "Edited source");
  updateProject(dataDir, projectDir, { deckPath: target, activeSnapshotId: null });
  mkdirSync(target);
  put(join(target, "keep.txt"), "do not replace");

  assert.throws(() => restoreSnapshot(dataDir, projectDir, snapshot.id), (error) =>
    error.message.includes("DECK_TARGET_MISMATCH") && error.message.includes(original) && error.message.includes(target));
  assert.throws(() => restoreSnapshot(dataDir, projectDir, snapshot.id, { forceTarget: true }));
  assert.equal(text(outline), "Edited source");
  assert.equal(text(join(target, "keep.txt")), "do not replace");
  assert.equal(loadProject(projectDir).project.activeSnapshotId, null);
  assert.equal(loadProject(projectDir).project.previewStale, false);
  assert.ok(readdirSync(dirname(target)).every((name) => !name.endsWith(".tmp")));

  rmSync(join(target, "keep.txt"));
  rmdirSync(target);
  const restored = restoreSnapshot(dataDir, projectDir, snapshot.id, { forceTarget: true });
  assert.equal(restored.restoredDeck, true);
  assert.equal(restored.restoredSources, true);
  assert.equal(text(target), "Original deck");
  assert.equal(text(original), "Changed original deck");
  assert.equal(text(outline), "Original source");
  assert.equal(loadProject(projectDir).project.previewStale, true);
  assert.equal(createSnapshot(dataDir, projectDir, { allowStale: true }).deckPath, "output/alternate.pptx");
  assert.equal(loadProject(projectDir).project.previewStale, true);
});

test("validates template input before publishing a workspace and leaves the anchor v2 on restore", (t) => {
  const { dataDir, projectDir, root } = fixture(t);
  const wrongExtension = join(root, "template.txt");
  put(wrongExtension, "wrong");
  const directory = join(root, "not-a-file.potx");
  mkdirSync(directory);
  for (const templatePath of [wrongExtension, directory, join(root, "missing.pptx")]) {
    assert.throws(() => initProject(dataDir, { projectDir, templatePath }), /existing \.pptx or \.potx file/);
    assert.equal(existsSync(projectDir), false);
  }
  const { project } = initProject(dataDir, { projectDir });
  put(join(projectDir, project.deckPath), "Deck");
  const snapshot = createSnapshot(dataDir, project.workspaceFile);
  assert.equal(restoreSnapshot(dataDir, project.workspaceFile, snapshot.id).restoredDeck, true);
  const raw = JSON.parse(text(project.workspaceFile));
  assert.equal(raw.schemaVersion, 2);
  assert.equal(raw.review.previewStale, true);
  assert.equal(raw.review.activeSnapshotId, snapshot.id);
  assert.equal(Object.hasOwn(raw, "projectDir"), false);
  assert.equal(Object.hasOwn(raw, "previewStale"), false);
});

test("initializes, snapshots and restores when Git is missing from PATH", (t) => {
  const { root, dataDir, projectDir } = fixture(t);
  const storeUrl = new URL("../src/project-store.mjs", import.meta.url).href;
  const result = spawnSync(process.execPath, [
    "--input-type=module", "-e", [
      'import assert from "node:assert/strict";',
      'import { existsSync, readFileSync, writeFileSync } from "node:fs";',
      'import { join } from "node:path";',
      "import * as store from " + JSON.stringify(storeUrl) + ";",
      "const [dataDir, projectDir] = process.argv.slice(1);",
      "const { project, gitCommit } = store.initProject(dataDir, { projectDir });",
      "assert.equal(gitCommit, null);",
      "assert.equal(existsSync(join(projectDir, '.git')), false);",
      "assert.deepEqual(store.getRecentGitLog(projectDir), []);",
      "const deck = join(projectDir, project.deckPath);",
      "writeFileSync(deck, 'deck contents');",
      "const snapshot = store.createSnapshot(dataDir, projectDir);",
      "assert.equal(snapshot.gitCommit, null);",
      "writeFileSync(deck, 'replacement');",
      "assert.equal(store.restoreSnapshot(dataDir, projectDir, snapshot.id).restoredDeck, true);",
      "assert.equal(readFileSync(deck, 'utf8'), 'deck contents');",
    ].join("\n"), dataDir, projectDir,
  ], {
    cwd: resolve(root),
    env: { ...process.env, PATH: root },
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(result.status, 0, String(result.error ?? result.stderr));
});

test("persists settings atomically, normalizes malformed files, and applies retentionCount to new projects", (t) => {
  const { dataDir, projectDir, root } = fixture(t);
  const defaults = {
    version: 1,
    theme: "auto",
    language: "auto",
    defaultAspect: "16:9",
    defaultProjectsDir: "",
    retentionCount: 5,
    verifyWidth: 1600,
  };
  assert.deepEqual(readSettings(dataDir), defaults);

  const saved = saveSettings(dataDir, {
    theme: "dark",
    language: "en",
    defaultAspect: "4:3",
    defaultProjectsDir: "  " + join(root, "Projects") + "  ",
    retentionCount: 10,
    verifyWidth: 2400,
  });
  const expected = {
    version: 1,
    theme: "dark",
    language: "en",
    defaultAspect: "4:3",
    defaultProjectsDir: join(root, "Projects"),
    retentionCount: 10,
    verifyWidth: 2400,
  };
  assert.deepEqual(saved, expected);
  assert.deepEqual(readSettings(dataDir), expected);
  assert.deepEqual(JSON.parse(text(join(dataDir, "settings.json"))), expected);
  assert.deepEqual(readdirSync(dataDir).filter((name) => name.endsWith(".tmp")), []);

  // Partial update preserves untouched fields and allows clearing defaultProjectsDir.
  const partial = saveSettings(dataDir, { theme: "light", defaultProjectsDir: "   " });
  assert.deepEqual(partial, { ...expected, theme: "light", defaultProjectsDir: "" });
  assert.deepEqual(readSettings(dataDir), partial);

  // Newly created projects inherit retentionCount from saved settings.
  const { project } = initProject(dataDir, { projectDir });
  assert.equal(project.review.retentionCount, 10);
  assert.equal(loadProject(projectDir).history.retentionCount, 10);

  // Validation rejects out-of-range or mistyped patches without clobbering saved settings.
  for (const invalidPatch of [
    null,
    [],
    { theme: "sepia" },
    { language: "fr" },
    { defaultAspect: "16:10" },
    { defaultProjectsDir: 123 },
    { retentionCount: 0 },
    { retentionCount: 51 },
    { retentionCount: 3.5 },
    { verifyWidth: 639 },
    { verifyWidth: 3841 },
    { verifyWidth: 1600.5 },
  ]) {
    assert.throws(() => saveSettings(dataDir, invalidPatch));
  }
  assert.deepEqual(readSettings(dataDir), partial);

  // Malformed or corrupt settings.json falls back safely per field.
  const settingsPath = join(dataDir, "settings.json");
  put(settingsPath, "{not valid json");
  assert.deepEqual(readSettings(dataDir), defaults);
  put(settingsPath, "[]");
  assert.deepEqual(readSettings(dataDir), defaults);
  put(settingsPath, JSON.stringify({
    version: 99,
    theme: "dark",
    language: "ja",
    defaultAspect: "4:3",
    defaultProjectsDir: "  D:/decks  ",
    retentionCount: 999,
    verifyWidth: 1280,
  }));
  assert.deepEqual(readSettings(dataDir), {
    version: 1,
    theme: "dark",
    language: "auto",
    defaultAspect: "4:3",
    defaultProjectsDir: "D:/decks",
    retentionCount: 5,
    verifyWidth: 1280,
  });
});

test("resolves omitted projectDir and aspect from settings and exposes settings in getProjectContext", (t) => {
  const { dataDir, root } = fixture(t);
  const nowDate = new Date();
  const today = [
    String(nowDate.getFullYear()).padStart(4, "0"),
    String(nowDate.getMonth() + 1).padStart(2, "0"),
    String(nowDate.getDate()).padStart(2, "0"),
  ].join("-");

  // Empty context still includes settings.
  const emptyContext = getProjectContext(dataDir);
  assert.equal(emptyContext.project, null);
  assert.deepEqual(emptyContext.settings, readSettings(dataDir));

  // Omitting projectDir when defaultProjectsDir is empty throws an actionable error.
  for (const projectDir of [undefined, "", "   "]) {
    assert.throws(
      () => initProject(dataDir, { projectDir, title: "No Default Dir" }),
      /project_dir is required.*defaultProjectsDir/i,
    );
  }

  // Configure defaultProjectsDir and defaultAspect = 4:3.
  const projectsRoot = join(root, "Default Decks");
  const saved = saveSettings(dataDir, {
    defaultProjectsDir: projectsRoot,
    defaultAspect: "4:3",
    verifyWidth: 2400,
  });
  assert.deepEqual(getProjectContext(dataDir).settings, saved);

  // Omitting projectDir and aspect derives <YYYY-MM-DD>-<slug> inside defaultProjectsDir and inherits defaultAspect.
  const first = initProject(dataDir, { title: "Thesis Defense!" }).project;
  assert.equal(first.projectDir, join(projectsRoot, `${today}-thesis-defense`));
  assert.equal(first.aspect, "4:3");
  assert.equal(first.id, "thesis-defense");
  assert.match(text(join(first.projectDir, first.buildScript)), /slide_width = Inches\(10\)/);

  // Second call with the same title gets a -2 suffix without colliding; explicit aspect overrides defaultAspect.
  const second = initProject(dataDir, { title: "Thesis Defense!", aspect: "16:9" }).project;
  assert.equal(second.projectDir, join(projectsRoot, `${today}-thesis-defense-2`));
  assert.equal(second.aspect, "16:9");
  assert.match(text(join(second.projectDir, second.buildScript)), /slide_width = Inches\(13\.333/);

  // Omitting both projectDir and title falls back to "presentation".
  const untitled = initProject(dataDir, {}).project;
  assert.equal(untitled.projectDir, join(projectsRoot, `${today}-presentation`));
  assert.equal(untitled.id, "presentation");
  assert.equal(untitled.title, "Presentation");
  assert.equal(untitled.aspect, "4:3");

  // Active context also includes settings.
  const activeContext = getProjectContext(dataDir);
  assert.equal(activeContext.project.workspaceFile, untitled.workspaceFile);
  assert.deepEqual(activeContext.settings, saved);
});
