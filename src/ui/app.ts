import { App, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";

type ToolResult = Awaited<ReturnType<App["callServerTool"]>>;
type HostContext = NonNullable<ReturnType<App["getHostContext"]>>;
type Mode = "browse" | "pin" | "box";
type AnnotationStatus = "open" | "resolved";
type Point = { xIn: number; yIn: number };
type Geometry = Point & { wIn: number; hIn: number };
type ShapeRef = { index: number; name: string };
type ShapeBounds<T> = { leftIn: T; topIn: T; widthIn: T; heightIn: T };
type Shape = ShapeRef & { isAnchor: boolean } & ShapeBounds<number>;
type ShapeRecord = ShapeRef & { isAnchor: boolean } & ShapeBounds<number | null>;
type ShapeMap = { widthIn: number; heightIn: number; shapes: ShapeRecord[] };
type AnnotationInput = Geometry & {
  id?: string;
  slideNumber: number;
  kind: "pin" | "box" | "shape";
  shapeIndex: number | null;
  shapeName: string | null;
  comment: string;
  status: AnnotationStatus;
};
type Annotation = AnnotationInput & { id: string; resolutionNote?: string };
type Slide = {
  slideNumber: number;
  sha256: string | null;
  approved: boolean;
  openAnnotationCount: number;
  changedFromPrev: boolean;
};
type Snapshot = {
  id: string;
  note: string;
  milestone: boolean;
  createdAt: string;
  deckFile: string | null;
  gitCommit: string | null;
  slideCount?: number;
  slides: Record<string, string>;
  changedSlides: number[];
};
type ProjectRef = { projectDir: string; title: string };
type Project = ProjectRef & {
  approvedSlides: number[];
  previewStale?: boolean;
  template?: { file: string } | null;
  relay?: { stage?: keyof typeof relayStageLabels };
};
type ProjectState = {
  activeProjectDir: string | null;
  projects: ProjectRef[];
  project: Project | null;
  annotations: Annotation[];
  snapshots: Snapshot[];
  selectedSnapshotId: string | null;
  slides: Slide[];
  focusSlideNumber?: number;
};
type Draft = { annotation: AnnotationInput; hits: ShapeRef[] };
type Drag = { pointerId: number; origin: Point; clientX: number; clientY: number };
type WorkspaceTab = "open" | "create";
type PickerMode = "workspace" | "folder" | "template";
type RestoreResult = { restoredDeck: boolean; restoredSources: boolean; previewStale: boolean };
type Entry = { projectDir?: string; focus?: number };

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少界面元素 ${id}`);
  return node as T;
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") {
  const child = document.createElement(tag);
  child.className = className;
  child.textContent = text;
  return child;
}

function button(text: string, className = "") {
  const control = node("button", className, text);
  control.type = "button";
  return control;
}

function icon(name: "check", className = "") {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  const use = document.createElementNS(namespace, "use");
  svg.classList.add("icon");
  if (className) svg.classList.add(className);
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", `#icon-${name}`);
  svg.append(use);
  return svg;
}

const ui = {
  themeToggle: element<HTMLButtonElement>("theme-toggle"),
  statusChip: element("status-chip"),
  statusLabel: element("status-label"),
  project: element<HTMLSelectElement>("project"),
  projectMeta: element("project-meta"),
  projectTemplate: element("project-template"),
  projectStage: element("project-stage"),
  workspaceTrigger: element<HTMLButtonElement>("workspace-dialog-trigger"),
  versionToolbar: element("version-toolbar"),
  snapshot: element<HTMLSelectElement>("snapshot"),
  capture: element<HTMLButtonElement>("capture"),
  milestone: element<HTMLButtonElement>("milestone"),
  restore: element<HTMLButtonElement>("restore"),
  verifyPage: element<HTMLButtonElement>("verify-page"),
  verifyAll: element<HTMLButtonElement>("verify-all"),
  verifyStale: element<HTMLButtonElement>("verify-stale"),
  notice: element("notice"),
  message: element("message"),
  retry: element<HTMLButtonElement>("retry"),
  empty: element("empty"),
  emptyTitle: element("empty-title"),
  emptyDetail: element("empty-detail"),
  emptyActions: element("empty-actions"),
  emptyOpen: element<HTMLButtonElement>("empty-open"),
  emptyCreate: element<HTMLButtonElement>("empty-create"),
  workspace: element("workspace"),
  pagePosition: element("page-position"),
  approval: element<HTMLInputElement>("approval"),
  approvalLabel: element("approval-label"),
  modes: Array.from(document.querySelectorAll<HTMLButtonElement>("[data-mode]")),
  compareToggle: element<HTMLButtonElement>("compare-toggle"),
  compareControls: element("compare-controls"),
  beforeVersion: element<HTMLSelectElement>("before-version"),
  afterVersion: element("after-version"),
  snapshotDetail: element("snapshot-detail"),
  previewStale: element("preview-stale"),
  canvasBay: element("canvas-bay"),
  placeholder: element("canvas-placeholder"),
  canvas: element("canvas"),
  slideImage: element<HTMLImageElement>("slide-image"),
  beforeImage: element<HTMLImageElement>("before-image"),
  splitBar: element("split-bar"),
  hotspots: element("hotspots"),
  markers: element("markers"),
  dragBox: element("drag-box"),
  stageFooter: element("stage-footer"),
  stageHint: element("stage-hint"),
  retryShapes: element<HTMLButtonElement>("retry-shapes"),
  annotationForm: element<HTMLFormElement>("annotation-form"),
  editorTitle: element("editor-title"),
  editorLocation: element("editor-location"),
  editorHits: element("editor-hits"),
  editorClose: element<HTMLButtonElement>("editor-close"),
  editorSave: element<HTMLButtonElement>("editor-save"),
  comment: element<HTMLTextAreaElement>("comment"),
  wipeControls: element("wipe-controls"),
  wipe: element<HTMLInputElement>("wipe"),
  showBefore: element<HTMLButtonElement>("show-before"),
  showAfter: element<HTMLButtonElement>("show-after"),
  slideCount: element("slide-count"),
  previous: element<HTMLButtonElement>("prev-slide"),
  next: element<HTMLButtonElement>("next-slide"),
  filmstrip: element("filmstrip"),
  openCount: element("open-count"),
  filter: element<HTMLSelectElement>("annotation-filter"),
  scopes: Array.from(document.querySelectorAll<HTMLButtonElement>("[data-scope]")),
  list: element("annotation-list"),
  send: element<HTMLButtonElement>("send"),
  context: element<HTMLButtonElement>("context"),
  relayHint: element("relay-hint"),
  dialog: element<HTMLDialogElement>("tool-dialog"),
  dialogForm: element<HTMLFormElement>("dialog-form"),
  dialogTitle: element("dialog-title"),
  dialogClose: element<HTMLButtonElement>("dialog-close"),
  dialogCancel: element<HTMLButtonElement>("dialog-cancel"),
  dialogDescription: element("dialog-description"),
  dialogFields: element("dialog-fields"),
  workspaceTabs: element("workspace-tabs"),
  workspaceFields: element("workspace-fields"),
  projectDirInput: element<HTMLInputElement>("project-dir"),
  pathPickers: Array.from(document.querySelectorAll<HTMLButtonElement>("[data-picker]")),
  dialogPathStatus: element("dialog-path-status"),
  dialogError: element("dialog-error"),
  dialogSubmit: element<HTMLButtonElement>("dialog-submit"),
};

const workspaceTabs = {
  open: {
    control: element<HTMLButtonElement>("workspace-open-tab"),
    panel: element("workspace-open-panel"),
    submit: "打开工程",
  },
  create: {
    control: element<HTMLButtonElement>("workspace-create-tab"),
    panel: element("workspace-create-panel"),
    submit: "创建工程",
  },
};
const pickerTitles: Record<PickerMode, string> = {
  workspace: "选择 Diapo PPT Studio 工作区文件",
  folder: "选择新建工程存放目录",
  template: "选择 .pptx / .potx 模板文件",
};

const app = new App({ name: "Diapo PPT Studio", version: "1.0.0" }, {}, { autoResize: false });
const unbound: ProjectState = {
  activeProjectDir: null,
  projects: [],
  project: null,
  annotations: [],
  snapshots: [],
  selectedSnapshotId: null,
  slides: [],
};
let state = unbound;
let slideNumber = 0;
let mode: Mode = "browse";
let compare = false;
let beforeId = "";
let scope: "page" | "all" = "page";
let filter: AnnotationStatus | "all" = "open";
let selectedId = "";
let hoveredId = "";
let draft: Draft | null = null;
let editorReturnFocus: HTMLElement | null = null;
let drag: Drag | null = null;
let stageImageReady = false;
let stageImageError = false;
let beforeImageReady = false;
let beforeImageError = false;
let shapes: ShapeMap | null = null;
let shapeError = false;
let ready = false;
let connectFailed = false;
let loading = false;
let busy = false;
let busyLabel = "";
let relaying = false;
let globalView = false;
let noConversation = false;
let stateVersion = 0;
let stageVersion = 0;
let shapeVersion = 0;
let entryInput: Entry = {};
let pendingEntry: Entry | null = null;
let retryAction: (() => void) | null = null;
let dialogAction: ((data: FormData) => Promise<void>) | null = null;
let dialogBusy = false;
let pickingPath = false;
let wipePointer: number | null = null;

const currentPath = () => state.project?.projectDir;
const currentSlide = () => state.slides.find((slide) => slide.slideNumber === slideNumber);
const historical = () => Boolean(state.selectedSnapshotId);
const staleLivePreview = () => !historical() && state.project?.previewStale === true;
const beforeOptions = () => state.snapshots.filter((snapshot) => snapshot.id !== state.selectedSnapshotId);
const canAnnotate = () => !loading && !busy && !compare && !historical() && !staleLivePreview() &&
  stageImageReady && shapes !== null;

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function unpack<T>(result: ToolResult): T {
  const content = (result.content ?? []).flatMap((block) => block.type === "text" ? [block.text] : []);
  if (result.isError) {
    const details = result.structuredContent as { message?: string } | undefined;
    throw new Error(content.join("\n") || details?.message || "工程操作失败。");
  }
  if (result.structuredContent) return result.structuredContent as T;
  for (const text of content) {
    try {
      return JSON.parse(text) as T;
    } catch {
      // Informational text can accompany the JSON result.
    }
  }
  throw new Error(content[0] || "工具没有返回工程数据。");
}

type Task = { rank: number; image: boolean; run: () => Promise<void> };
const tasks: Task[] = [];
let activeTools = 0;
let activeImages = 0;

function dispatchTools() {
  tasks.sort((a, b) => a.rank - b.rank);
  while (activeTools < 4) {
    const index = tasks.findIndex((task) => !task.image || activeImages < 2);
    if (index === -1) break;
    const [task] = tasks.splice(index, 1);
    activeTools++;
    if (task.image) activeImages++;
    void task.run().finally(() => {
      activeTools--;
      if (task.image) activeImages--;
      dispatchTools();
    });
  }
}

function schedule<T>(rank: number, image: boolean, request: () => Promise<T>) {
  let task!: Task;
  const promise = new Promise<T>((resolve, reject) => {
    task = {
      rank,
      image,
      run: async () => {
        try {
          resolve(await request());
        } catch (error) {
          reject(error);
        }
      },
    };
    tasks.push(task);
  });
  dispatchTools();
  return { task, promise };
}

async function requestTool<T>(name: string, args: Record<string, unknown>, timeout?: number) {
  return unpack<T>(await app.callServerTool({ name, arguments: args }, timeout ? { timeout } : undefined));
}

function callTool<T>(name: string, args: Record<string, unknown>, timeout?: number) {
  return schedule(0, false, () => requestTool<T>(name, args, timeout)).promise;
}

type ImageRequest = {
  projectDir: string;
  snapshotId: string | null;
  slideNumber: number;
  sha: string | null;
};
type ImageJob = { task: Task; promise: Promise<string | null>; consumers: Array<() => boolean> };
const images = new Map<string, string>();
const imageJobs = new Map<string, ImageJob>();
let imageCacheSize = 0;
let liveImageVersion = 0;

function rememberImage(key: string, image: string) {
  images.set(key, image);
  imageCacheSize += image.length;
  while (imageCacheSize > 34_000_000 && images.size > 1) {
    const oldest = images.keys().next().value!;
    imageCacheSize -= images.get(oldest)!.length;
    images.delete(oldest);
  }
}

function fetchImage(request: ImageRequest, priority: "stage" | "thumb", needed: () => boolean) {
  const { projectDir, snapshotId, slideNumber: page, sha } = request;
  const key = JSON.stringify([projectDir, snapshotId, page, sha, snapshotId ? 0 : liveImageVersion]);
  const cached = images.get(key);
  if (cached) {
    images.delete(key);
    images.set(key, cached);
    return Promise.resolve(cached);
  }
  const rank = priority === "stage" ? 1 : 2;
  const previous = imageJobs.get(key);
  if (previous) {
    previous.consumers.push(needed);
    previous.task.rank = Math.min(rank, previous.task.rank);
    return previous.promise;
  }
  const consumers = [needed];
  const job = schedule(rank, true, async () => {
    if (!consumers.some((consumer) => consumer())) return null;
    const { dataUrl } = await requestTool<{ dataUrl: string | null }>("ui_get_slide_image", {
      project_dir: projectDir,
      slide_number: page,
      ...(snapshotId ? { snapshot_id: snapshotId } : {}),
    });
    if (dataUrl && /^data:image\/(?:png|jpeg|webp);base64,/i.test(dataUrl)) {
      rememberImage(key, dataUrl);
      return dataUrl;
    }
    return null;
  });
  job.promise = job.promise.finally(() => imageJobs.delete(key));
  imageJobs.set(key, { ...job, consumers });
  return job.promise;
}

const shapeCache = new Map<number, Promise<ShapeMap>>();

function fetchShapes(projectDir: string, page: number) {
  let result = shapeCache.get(page);
  if (!result) {
    result = callTool<ShapeMap>("ui_get_slide_shapes", { project_dir: projectDir, slide_number: page })
      .then((data) => {
        if (!(data.widthIn > 0 && data.heightIn > 0 && Array.isArray(data.shapes))) {
          throw new Error("工具没有返回有效的幻灯片尺寸。");
        }
        return data;
      });
    shapeCache.set(page, result);
    const cached = result;
    void result.catch(() => {
      if (shapeCache.get(page) === cached) shapeCache.delete(page);
    });
  }
  return result;
}

function notice(message: string, error = false, retry: (() => void) | null = null) {
  retryAction = retry;
  ui.notice.hidden = !message;
  ui.notice.dataset.error = String(error);
  ui.message.textContent = message;
  ui.retry.hidden = !retry;
  renderStatus();
}

function renderStatus() {
  const stale = staleLivePreview();
  const pageLoading = slideNumber > 0 && (!stageImageReady ||
    (compare ? !beforeImageReady : !historical() && !stale && !shapes));
  let status = "synced";
  let label = historical() ? "快照预览" : `${state.slides.length} 页 · 已同步`;
  if (connectFailed || (!ui.notice.hidden && ui.notice.dataset.error === "true")) {
    status = "error";
    label = "出错了";
  } else if (!ready || busy || loading) {
    status = "loading";
    label = !ready ? "连接中" : busy ? busyLabel : "加载中";
  } else if (stageImageError || beforeImageError || shapeError) {
    status = "error";
    label = "预览错误";
  } else if (stale || !state.project || !state.slides.length) {
    status = "stale";
    label = stale ? "预览待同步" : state.project ? "待验片" : "未打开";
  } else if (pageLoading) {
    status = "loading";
    label = "加载中";
  }
  ui.statusChip.dataset.status = status;
  if (ui.statusLabel.textContent !== label) ui.statusLabel.textContent = label;
}

function option(value: string, text: string) {
  const entry = node("option", "", text);
  entry.value = value;
  return entry;
}

const versionDate = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function snapshotContents(snapshot: Snapshot) {
  if (snapshot.deckFile) return "含 .pptx";
  if (snapshot.slideCount === 0) return snapshot.gitCommit ? "仅源码" : "无留存内容";
  return snapshot.gitCommit ? "仅源码+预览" : "仅预览";
}

function snapshotLabel(snapshot: Snapshot, latest: boolean) {
  const date = new Date(snapshot.createdAt);
  const timestamp = Number.isNaN(date.valueOf()) ? "" : ` · ${versionDate.format(date)}`;
  const note = snapshot.note ? ` · ${snapshot.note.replace(/\s+/g, " ")}` : "";
  return `${snapshot.milestone ? "里程碑 · " : ""}${latest ? "最新快照" : "历史快照"} ${snapshot.id} · ${snapshotContents(snapshot)}${timestamp} · ${snapshot.changedSlides.length} 页变动${note}`;
}

const relayStageLabels = { drafting: "起草中", building: "构建中", iterating: "迭代中", ready: "已就绪" };

function renderToolbar() {
  const projectDir = currentPath() ?? "";
  const projects = state.projects.slice();
  if (state.project && !projects.some((project) => project.projectDir === projectDir)) {
    projects.unshift(state.project);
  }
  const placeholder = option("", ready ? "选择工程" : "正在连接…");
  placeholder.disabled = true;
  ui.project.replaceChildren(placeholder,
    ...projects.map((project) => {
      const entry = option(project.projectDir, project.title || project.projectDir);
      entry.title = project.projectDir;
      return entry;
    }));
  ui.project.value = projectDir;
  ui.project.title = projectDir;
  const template = state.project?.template?.file;
  const stage = state.project?.relay?.stage;
  const stageLabel = stage && relayStageLabels[stage];
  ui.projectMeta.hidden = !template && !stageLabel;
  ui.projectTemplate.hidden = !template;
  ui.projectTemplate.title = template ?? "";
  ui.projectTemplate.textContent = template ? `模板 ${template.split(/[\\/]/).pop()}` : "";
  ui.projectStage.hidden = !stageLabel;
  ui.projectStage.textContent = stageLabel ? `阶段 ${stageLabel}` : "";
  ui.versionToolbar.hidden = !projectDir;
  ui.snapshot.hidden = !projectDir;
  const latest = state.snapshots[0];
  ui.snapshot.replaceChildren(option("", latest ? `实时预览 · ${latest.id}` : "实时预览"), ...state.snapshots.map(
    (snapshot, index) => option(snapshot.id, snapshotLabel(snapshot, index === 0)),
  ));
  ui.snapshot.value = state.selectedSnapshotId ?? "";

  const snapshot = state.snapshots.find((item) => item.id === state.selectedSnapshotId);
  ui.snapshot.title = snapshot ? snapshotLabel(snapshot, snapshot === latest)
    : latest ? `实时预览 · 最新快照 ${latest.id}` : "实时预览";
  ui.milestone.setAttribute("aria-pressed", String(Boolean(snapshot?.milestone)));
  ui.milestone.title = snapshot?.milestone ? "取消里程碑" : "标记里程碑";
  ui.restore.title = snapshot && !snapshot.deckFile && !snapshot.gitCommit
    ? "此快照没有可恢复的工程文件"
    : "将工程恢复到所选快照";
  ui.snapshotDetail.hidden = !snapshot;
  ui.snapshotDetail.textContent = snapshot ? snapshotLabel(snapshot, snapshot.id === state.snapshots[0]?.id) : "";
}

function relayCapabilities() {
  const capabilities = app.getHostCapabilities();
  const supportsText = (capability: { text?: object } | undefined) => Boolean(
    capability && (capability.text || Object.keys(capability).length === 0),
  );
  return {
    send: ready && !globalView && !noConversation && supportsText(capabilities?.message),
    context: ready && !globalView && !noConversation && supportsText(capabilities?.updateModelContext),
  };
}

function relayItems() {
  return state.annotations.filter((annotation) => annotation.status === "open" &&
    (scope === "all" || annotation.slideNumber === slideNumber));
}

function renderControls() {
  renderStatus();
  const locked = !ready || loading || busy;
  const stale = staleLivePreview();
  const slide = currentSlide();
  const snapshot = state.snapshots.find((item) => item.id === state.selectedSnapshotId);
  ui.project.disabled = locked || ui.project.options.length < 2;
  ui.workspaceTrigger.disabled = ui.emptyOpen.disabled = ui.emptyCreate.disabled = locked;
  ui.snapshot.disabled = locked;
  ui.capture.disabled = locked || historical() || stale;
  ui.milestone.disabled = locked || !snapshot;
  ui.restore.disabled = locked || !snapshot || (!snapshot.deckFile && !snapshot.gitCommit);
  ui.verifyPage.disabled = locked || !slide || historical() || stale;
  ui.verifyAll.disabled = ui.verifyStale.disabled = locked || historical();
  ui.previewStale.hidden = !stale;
  ui.approval.disabled = locked || !slide || historical();
  ui.approval.checked = slide?.approved ?? false;
  ui.approvalLabel.textContent = ui.approval.checked ? "本页已通过" : "本页通过";
  const pageIndex = state.slides.findIndex((item) => item.slideNumber === slideNumber);
  ui.previous.disabled = locked || pageIndex <= 0;
  ui.next.disabled = locked || pageIndex < 0 || pageIndex === state.slides.length - 1;
  ui.compareToggle.disabled = locked || !slide || beforeOptions().length === 0;
  ui.beforeVersion.disabled = locked;
  ui.retryShapes.disabled = locked;
  ui.editorClose.disabled = busy;
  ui.comment.disabled = ui.editorSave.disabled = locked || stale;
  for (const control of ui.modes) {
    control.disabled = locked || !slide || compare || historical() ||
      (control.dataset.mode !== "browse" && !canAnnotate());
    control.setAttribute("aria-pressed", String(control.dataset.mode === mode));
  }
  ui.canvas.dataset.mode = canAnnotate() ? mode : "browse";
  for (const control of ui.list.querySelectorAll<HTMLButtonElement>("button")) {
    control.disabled = locked || (stale && control.classList.contains("annotation-edit"));
  }
  const count = relayItems().length;
  const capabilities = relayCapabilities();
  ui.send.hidden = !capabilities.send;
  ui.context.hidden = !capabilities.context;
  ui.send.disabled = ui.context.disabled = locked || relaying || count === 0;
  ui.send.textContent = `发给 Agent 修改 (${count})`;
  ui.context.title = `将${scope === "all" ? "全部页" : "当前页"}的 ${count} 条待处理批注挂到下条消息`;
  ui.relayHint.hidden = capabilities.send && capabilities.context;
  ui.relayHint.textContent = globalView || noConversation
    ? "对话联动仅在对话侧栏中可用。"
    : !capabilities.send && !capabilities.context
      ? "当前宿主未开启对话联动。"
      : !capabilities.send ? "当前宿主未开启发送消息。" : "当前宿主未开启更新消息上下文。";
}

function projectEmpty() {
  ui.emptyTitle.textContent = connectFailed ? "未能连接审片台" : ready ? "暂无打开的工程" : "正在连接审片台";
  ui.emptyDetail.textContent = connectFailed
    ? "请在 Antigravity 中重新打开 Diapo PPT Studio。"
    : ready ? "打开 .pptstudio.json 工作区文件，或创建工程后开始审片。" : "正在读取工程和审片记录。";
  ui.emptyActions.hidden = !ready;
}

function populateCompare() {
  const versions = beforeOptions();
  if (!versions.some((snapshot) => snapshot.id === beforeId)) beforeId = versions[0]?.id ?? "";
  if (!beforeId || !currentSlide()) compare = false;
  ui.compareToggle.setAttribute("aria-expanded", String(compare));
  ui.compareControls.hidden = !compare;
  ui.beforeVersion.replaceChildren(...versions.map((snapshot) => option(
    snapshot.id,
    snapshotLabel(snapshot, snapshot.id === state.snapshots[0]?.id),
  )));
  ui.beforeVersion.value = beforeId;
  ui.afterVersion.textContent = `修改后 · ${state.selectedSnapshotId ?? "当前工作版本"}`;
}

function updatePagePosition() {
  ui.pagePosition.textContent = slideNumber
    ? `${String(slideNumber).padStart(2, "0")} / ${String(state.slides.length).padStart(2, "0")}` : "暂无页面";
}

function installState(next: ProjectState, focus?: number) {
  const changedProject = currentPath() !== next.project?.projectDir;
  const previousSlide = slideNumber;
  if (changedProject) {
    compare = false;
    beforeId = "";
    mode = "browse";
  }
  state = next;
  liveImageVersion++;
  shapeCache.clear();
  cancelDrag();
  closeDraft(false);
  const target = focus ?? (changedProject ? 0 : previousSlide);
  slideNumber = state.slides.find((slide) => slide.slideNumber === target)?.slideNumber
    ?? state.slides[0]?.slideNumber ?? 0;
  selectedId = "";
  hoveredId = "";
  ui.workspace.hidden = !state.project;
  ui.empty.hidden = Boolean(state.project);
  projectEmpty();
  renderToolbar();
  populateCompare();
  updatePagePosition();
  renderQueue();
  loadStage();
  renderFilmstrip();
  renderControls();
}

async function refreshState(projectDir?: string, snapshotId?: string, focus?: number) {
  const version = ++stateVersion;
  loading = true;
  renderControls();
  try {
    const next = await callTool<ProjectState>("ui_get_project_state", {
      ...(projectDir ? { project_dir: projectDir } : {}),
      ...(snapshotId ? { snapshot_id: snapshotId } : {}),
    });
    if (version === stateVersion) installState(next, focus);
  } catch (error) {
    if (version === stateVersion) {
      notice(`读取工程失败。${errorText(error)}`, true, () => void refreshState(projectDir, snapshotId, focus));
      renderToolbar();
    }
  } finally {
    if (version === stateVersion) {
      loading = false;
      renderControls();
      renderOverlay();
    }
  }
}

async function mutate(label: string, action: () => Promise<void>, activity = "处理中") {
  if (busy || loading || !ready) return;
  busy = true;
  busyLabel = activity;
  cancelDrag();
  notice(label);
  renderControls();
  try {
    await action();
  } finally {
    busy = false;
    renderControls();
    renderOverlay();
    flushEntry();
  }
}

function report(promise: Promise<unknown>) {
  void promise.catch((error) => notice(errorText(error), true));
}

function navigate(page: number, keepSelection = false) {
  if (page === slideNumber || loading || busy || !state.slides.some((slide) => slide.slideNumber === page)) return;
  slideNumber = page;
  if (!keepSelection) selectedId = "";
  hoveredId = "";
  cancelDrag();
  closeDraft(false);
  updatePagePosition();
  updateFilmstrip();
  renderQueue();
  loadStage();
  renderControls();
}

function filmLabel(slide: Slide) {
  return [
    `第 ${slide.slideNumber} 页`,
    slide.approved ? "已通过" : "",
    slide.openAnnotationCount ? `${slide.openAnnotationCount} 条待处理批注` : "",
    slide.changedFromPrev ? "较上一快照有变化" : "",
  ].filter(Boolean).join("，");
}

const thumbs = new Map<number, { control: HTMLButtonElement; meta: HTMLElement }>();
const thumbRequests = new WeakMap<Element, ImageRequest>();
const thumbObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    thumbObserver.unobserve(entry.target);
    const media = entry.target as HTMLElement;
    const request = thumbRequests.get(media);
    if (!request) continue;
    void fetchImage(request, "thumb", () => media.isConnected).then((url) => {
      if (!media.isConnected) return;
      if (!url) {
        media.textContent = "无预览";
        return;
      }
      const image = node("img");
      image.alt = "";
      image.decoding = "async";
      image.addEventListener("error", () => { media.textContent = "预览不可用"; }, { once: true });
      image.src = url;
      media.replaceChildren(image);
    }).catch(() => {
      if (media.isConnected) media.textContent = "预览不可用";
    });
  }
}, { root: ui.filmstrip });

function renderFilmstrip() {
  const projectDir = currentPath();
  thumbObserver.disconnect();
  thumbs.clear();
  const tiles = document.createDocumentFragment();
  if (projectDir) {
    for (const slide of state.slides) {
      const control = button("", "thumb");
      const meta = node("span", "thumb-meta");
      const media = node("span", "thumb-media", "载入中…");
      media.setAttribute("aria-hidden", "true");
      control.append(media, meta);
      control.addEventListener("click", () => navigate(slide.slideNumber));
      thumbRequests.set(media, {
        projectDir,
        snapshotId: state.selectedSnapshotId,
        slideNumber: slide.slideNumber,
        sha: slide.sha256,
      });
      thumbs.set(slide.slideNumber, { control, meta });
      tiles.append(control);
    }
  }
  ui.filmstrip.replaceChildren(tiles);
  ui.slideCount.textContent = String(state.slides.length);
  updateFilmstrip();
  for (const media of ui.filmstrip.querySelectorAll(".thumb-media")) thumbObserver.observe(media);
}

function updateFilmstrip() {
  for (const slide of state.slides) {
    const tile = thumbs.get(slide.slideNumber);
    if (!tile) continue;
    tile.control.setAttribute("aria-current", slide.slideNumber === slideNumber ? "page" : "false");
    tile.control.setAttribute("aria-label", filmLabel(slide));
    tile.control.title = filmLabel(slide);
    tile.meta.replaceChildren(node("span", "", String(slide.slideNumber).padStart(2, "0")));
    tile.meta.setAttribute("aria-hidden", "true");
    if (slide.approved) tile.meta.append(icon("check", "thumb-verified"));
    if (slide.openAnnotationCount) tile.meta.append(node("span", "thumb-notes", String(slide.openAnnotationCount)));
    if (slide.changedFromPrev) tile.meta.append(node("span", "thumb-changed"));
  }
  requestAnimationFrame(revealActiveThumb);
}

function revealActiveThumb() {
  const selected = thumbs.get(slideNumber)?.control;
  if (!selected) return;
  const tile = selected.getBoundingClientRect();
  const rail = ui.filmstrip.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(ui.filmstrip).gap);
  const left = tile.left - rail.left;
  const top = tile.top - rail.top;
  ui.filmstrip.scrollBy({
    left: left < -1 ? left : tile.right > rail.right + 1 ? left - 2 * (tile.width + gap) : 0,
    top: top < -1 ? top : Math.max(0, tile.bottom - rail.bottom),
  });
}

function renderWipe() {
  const showBoth = compare && stageImageReady && beforeImageReady;
  const value = Number(ui.wipe.value);
  ui.canvas.style.setProperty("--wipe", `${value}%`);
  ui.wipe.setAttribute("aria-valuetext", `修改前 ${value}%`);
  ui.wipeControls.hidden = !showBoth;
  ui.beforeImage.hidden = !showBoth || value === 0;
  ui.splitBar.hidden = !showBoth || (wipePointer === null && (value === 0 || value === 100));
  ui.canvas.dataset.comparison = String(showBoth);
  ui.slideImage.alt = `第 ${slideNumber} 页${compare ? "，修改后" : ""}`;
  ui.beforeImage.alt = `第 ${slideNumber} 页，修改前`;
}

function renderStageHint() {
  renderStatus();
  const stale = staleLivePreview();
  ui.retryShapes.hidden = !shapeError || historical() || compare || stale;
  if (stale) {
    ui.stageFooter.hidden = true;
    return;
  }
  ui.stageFooter.hidden = !slideNumber || (stageImageError && !shapeError);
  let hint = "正在读取幻灯片预览…";
  if (compare) {
    hint = stageImageReady && beforeImageReady ? "拖动滑块查看修改前后。"
      : beforeImageError ? "对比快照没有此页，或预览不可用。" : "正在读取对比预览…";
  } else if (historical()) {
    hint = "快照预览 · 切换至当前工作版本以定位批注或审批。";
  } else if (stageImageReady) {
    hint = shapeError ? "形状与尺寸暂不可用。"
      : !shapes ? "正在读取幻灯片尺寸与形状…"
        : ({
          browse: "点击形状可批注。带 !! 徽章的形状是 Morph 锚点。",
          pin: "点击画布落下图钉。",
          box: "在画布上拖动以框选区域。",
        })[mode];
  }
  ui.stageHint.textContent = hint;
}

async function loadStageImage(request: ImageRequest, image: HTMLImageElement, version: number) {
  const needed = () => version === stageVersion;
  const url = await fetchImage(request, "stage", needed);
  if (!needed()) return false;
  if (!url) throw new Error("没有预览图片。");
  image.src = url;
  await image.decode();
  return needed();
}

function loadStage() {
  const version = ++stageVersion;
  shapeVersion++;
  const slide = currentSlide();
  const projectDir = currentPath();
  stageImageReady = stageImageError = beforeImageReady = beforeImageError = shapeError = false;
  shapes = null;
  ui.canvas.hidden = true;
  ui.placeholder.hidden = false;
  ui.slideImage.removeAttribute("src");
  ui.beforeImage.removeAttribute("src");
  ui.placeholder.textContent = slide && projectDir ? "正在载入幻灯片…" : "暂无幻灯片预览。完成构建后可用「全量验片」生成预览。";
  renderWipe();
  renderOverlay();
  renderStageHint();
  if (!slide || !projectDir) return;

  const page = slide.slideNumber;
  const selected = state.selectedSnapshotId;
  void loadStageImage({ projectDir, snapshotId: selected, slideNumber: page, sha: slide.sha256 }, ui.slideImage, version)
    .then((visible) => {
      if (!visible) return;
      stageImageReady = true;
      ui.canvas.style.setProperty("--aspect", String(ui.slideImage.naturalWidth / ui.slideImage.naturalHeight));
      ui.canvas.hidden = false;
      ui.placeholder.hidden = true;
      renderWipe();
      renderStageHint();
      renderControls();
      renderOverlay();
    }).catch(() => {
      if (version !== stageVersion) return;
      stageImageError = true;
      ui.placeholder.textContent = selected ? "该快照的此页预览不可用。"
        : staleLivePreview() ? "本页预览不可用。" : "本页预览不可用。可在工具栏刷新本页。";
      renderStageHint();
    });

  const baseline = compare && state.snapshots.find((snapshot) => snapshot.id === beforeId);
  if (baseline) {
    const sha = baseline.slides[page];
    if (!sha) {
      beforeImageError = true;
      renderStageHint();
    } else {
      void loadStageImage({ projectDir, snapshotId: baseline.id, slideNumber: page, sha }, ui.beforeImage, version)
        .then((visible) => {
          if (!visible) return;
          beforeImageReady = true;
          renderWipe();
          renderStageHint();
        }).catch(() => {
          if (version !== stageVersion) return;
          beforeImageError = true;
          renderStageHint();
        });
    }
  }
  loadShapes();
}

function loadShapes() {
  const projectDir = currentPath();
  const page = slideNumber;
  if (!projectDir || !page || historical() || compare || staleLivePreview()) return;
  const version = ++shapeVersion;
  shapeError = false;
  renderStageHint();
  void fetchShapes(projectDir, page).then((data) => {
    if (version !== shapeVersion) return;
    shapes = data;
    renderStageHint();
    renderControls();
    renderOverlay();
  }).catch(() => {
    if (version !== shapeVersion) return;
    shapeError = true;
    renderStageHint();
  });
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function geometry(item: AnnotationInput | Shape): Geometry {
  if ("leftIn" in item) return { xIn: item.leftIn, yIn: item.topIn, wIn: item.widthIn, hIn: item.heightIn };
  return { xIn: item.xIn, yIn: item.yIn, wIn: item.wIn ?? 0, hIn: item.hIn ?? 0 };
}

function clipGeometry(rectangle: Geometry, map: ShapeMap): Geometry {
  const x = clamp(rectangle.xIn, 0, map.widthIn);
  const y = clamp(rectangle.yIn, 0, map.heightIn);
  return {
    xIn: x,
    yIn: y,
    wIn: Math.max(0, clamp(rectangle.xIn + rectangle.wIn, 0, map.widthIn) - x),
    hIn: Math.max(0, clamp(rectangle.yIn + rectangle.hIn, 0, map.heightIn) - y),
  };
}

function overlayGeometry(target: HTMLElement, map: ShapeMap, rectangle: Geometry, size: boolean) {
  const { xIn, yIn, wIn, hIn } = clipGeometry(rectangle, map);
  target.style.left = `${100 * xIn / map.widthIn}%`;
  target.style.top = `${100 * yIn / map.heightIn}%`;
  if (size) {
    target.style.width = `${100 * wIn / map.widthIn}%`;
    target.style.height = `${100 * hIn / map.heightIn}%`;
  } else {
    target.dataset.edgeX = xIn < 0.15 ? "start" : map.widthIn - xIn < 0.15 ? "end" : "";
    target.dataset.edgeY = yIn < 0.15 ? "start" : map.heightIn - yIn < 0.15 ? "end" : "";
  }
}

function shapeName(shape: ShapeRef) {
  return `#${shape.index}${shape.name ? ` / ${shape.name}` : ""}`;
}

function usableShapes(map: ShapeMap) {
  return map.shapes.filter((shape): shape is Shape =>
    [shape.leftIn, shape.topIn, shape.widthIn, shape.heightIn].every(Number.isFinite) &&
    (shape.widthIn ?? -1) >= 0 && (shape.heightIn ?? -1) >= 0,
  ).sort((a, b) => a.index - b.index);
}

const lineHitThicknessIn = 0.14;

function shapeHitbox(shape: Shape, map: ShapeMap) {
  const rect = geometry(shape);
  if (rect.wIn === 0 && rect.xIn >= 0 && rect.xIn <= map.widthIn) {
    rect.wIn = Math.min(lineHitThicknessIn, map.widthIn);
    rect.xIn = clamp(rect.xIn - rect.wIn / 2, 0, map.widthIn - rect.wIn);
  }
  if (rect.hIn === 0 && rect.yIn >= 0 && rect.yIn <= map.heightIn) {
    rect.hIn = Math.min(lineHitThicknessIn, map.heightIn);
    rect.yIn = clamp(rect.yIn - rect.hIn / 2, 0, map.heightIn - rect.hIn);
  }
  return clipGeometry(rect, map);
}

function shapeHits(map: ShapeMap, selection: Geometry, kind: "pin" | "box") {
  return usableShapes(map).reverse().filter((shape) => {
    const { xIn, yIn, wIn, hIn } = shapeHitbox(shape, map);
    if (wIn <= 0 || hIn <= 0) return false;
    if (kind === "pin") {
      return selection.xIn >= xIn && selection.xIn <= xIn + wIn &&
        selection.yIn >= yIn && selection.yIn <= yIn + hIn;
    }
    return selection.xIn < xIn + wIn && selection.xIn + selection.wIn > xIn &&
      selection.yIn < yIn + hIn && selection.yIn + selection.hIn > yIn;
  });
}

function annotationNumbers() {
  const counts = new Map<number, number>();
  const numbers = new Map<string, number>();
  for (const annotation of state.annotations) {
    const number = (counts.get(annotation.slideNumber) ?? 0) + 1;
    counts.set(annotation.slideNumber, number);
    numbers.set(annotation.id, number);
  }
  return numbers;
}

function renderOverlay() {
  ui.hotspots.replaceChildren();
  ui.markers.replaceChildren();
  const map = shapes;
  if (!map || !stageImageReady || compare || historical() || staleLivePreview()) return;
  if (mode === "browse") {
    for (const shape of usableShapes(map)) {
      const hitbox = shapeHitbox(shape, map);
      if (hitbox.wIn <= 0 || hitbox.hIn <= 0) continue;
      const anchor = shape.isAnchor || shape.name.startsWith("!!");
      const hotspot = button("", anchor ? "hotspot anchor" : "hotspot");
      const label = `${shapeName(shape)}${anchor ? " · Morph 锚点" : ""}`;
      hotspot.dataset.shapeIndex = String(shape.index);
      hotspot.title = label;
      hotspot.setAttribute("aria-label", `批注形状 ${label}`);
      hotspot.disabled = !canAnnotate();
      if (draft?.annotation.kind === "shape" && draft.annotation.shapeIndex === shape.index) {
        hotspot.dataset.selected = "";
      }
      if (anchor) hotspot.append(node("span", "anchor-badge", "!!"));
      overlayGeometry(hotspot, map, hitbox, true);
      hotspot.addEventListener("click", () => newDraft("shape", clipGeometry(geometry(shape), map), [shape]));
      ui.hotspots.append(hotspot);
    }
  }
  const numbers = annotationNumbers();
  for (const annotation of state.annotations) {
    if (annotation.slideNumber !== slideNumber || annotation.status !== "open") continue;
    const rectangle = geometry(annotation);
    const box = annotation.kind === "box" && rectangle.wIn > 0 && rectangle.hIn > 0;
    const marker = button("", box ? "marker marker-box" : "marker");
    marker.append(node("span", "marker-num", String(numbers.get(annotation.id))));
    marker.title = annotation.comment;
    marker.setAttribute("aria-label", `批注 ${numbers.get(annotation.id)}，${annotation.comment}`);
    marker.disabled = loading || busy;
    overlayGeometry(marker, map, rectangle, box);
    linkEvents(marker, annotation.id);
    marker.addEventListener("click", () => revealAnnotation(annotation));
    ui.markers.append(marker);
  }
  paintLinked();
}

function paintLinked() {
  for (const root of [ui.markers, ui.list]) {
    for (const item of root.querySelectorAll<HTMLElement>("[data-annotation-id]")) {
      const id = item.dataset.annotationId;
      item.classList.toggle("is-linked", id === hoveredId || id === selectedId);
    }
  }
}

function linkEvents(item: HTMLElement, id: string) {
  item.dataset.annotationId = id;
  const enter = () => {
    hoveredId = id;
    paintLinked();
  };
  const leave = () => {
    if (hoveredId === id) hoveredId = "";
    paintLinked();
  };
  item.addEventListener("pointerenter", enter);
  item.addEventListener("pointerleave", leave);
  item.addEventListener("focusin", enter);
  item.addEventListener("focusout", (event) => {
    if (!(event.relatedTarget instanceof Node) || !item.contains(event.relatedTarget)) leave();
  });
}

function revealAnnotation(annotation: Annotation) {
  selectedId = annotation.id;
  if (filter === "resolved") {
    filter = "open";
    renderQueue();
  }
  paintLinked();
  const row = [...ui.list.children].find((item) => (item as HTMLElement).dataset.annotationId === annotation.id);
  row?.querySelector("button")?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: "nearest" });
}

const kinds: Record<AnnotationInput["kind"], string> = { pin: "图钉", box: "区域", shape: "形状" };

function dimensions(annotation: AnnotationInput) {
  const rect = geometry(annotation);
  const values = `x ${rect.xIn.toFixed(4)}，y ${rect.yIn.toFixed(4)}`;
  if (annotation.kind === "pin") return `${values} 英寸`;
  return `${values}，宽 ${rect.wIn.toFixed(4)}，高 ${rect.hIn.toFixed(4)} 英寸`;
}

function persistedShape(annotation: AnnotationInput): ShapeRef | null {
  if (annotation.shapeIndex == null) return null;
  return { index: annotation.shapeIndex, name: annotation.shapeName ?? "" };
}

function locationText(annotation: AnnotationInput) {
  const shape = persistedShape(annotation);
  return `${dimensions(annotation)}${shape ? ` · ${shapeName(shape)}` : ""}`;
}

function openDraft(next: Draft) {
  if (loading || busy || staleLivePreview()) return;
  cancelDrag();
  editorReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  draft = next;
  const { annotation, hits } = next;
  ui.editorTitle.textContent = annotation.id ? "编辑批注" : `添加${kinds[annotation.kind]}批注`;
  ui.editorLocation.textContent = `第 ${annotation.slideNumber} 页 · ${locationText(annotation)}`;
  ui.editorHits.hidden = annotation.kind !== "box";
  ui.editorHits.replaceChildren(...(hits.length
    ? hits.map((shape) => node("li", "", shapeName(shape)))
    : [node("li", "", "区域内没有命中形状。")]));
  ui.comment.value = annotation.comment;
  ui.annotationForm.hidden = false;
  renderDraftGeometry();
  ui.comment.focus({ preventScroll: true });
  ui.annotationForm.scrollIntoView({ block: "nearest" });
}

function newDraft(kind: AnnotationInput["kind"], rect: Geometry, hits: ShapeRef[]) {
  if (!canAnnotate()) return;
  const top = hits[0];
  openDraft({
    annotation: {
      ...rect, slideNumber, kind, shapeIndex: top?.index ?? null, shapeName: top?.name ?? null,
      comment: "", status: "open",
    },
    hits,
  });
}

function editAnnotation(annotation: Annotation) {
  if (state.slides.some((slide) => slide.slideNumber === annotation.slideNumber)) {
    navigate(annotation.slideNumber, true);
  }
  selectedId = annotation.id;
  paintLinked();
  const primary = persistedShape(annotation);
  const hits = annotation.kind === "box" && canAnnotate() && shapes && annotation.slideNumber === slideNumber
    ? shapeHits(shapes, geometry(annotation), "box")
    : primary ? [primary] : [];
  openDraft({ annotation, hits });
}

function renderDraftGeometry() {
  const annotation = draft?.annotation;
  const map = shapes;
  const anchored = annotation && map && stageImageReady && annotation.slideNumber === slideNumber;
  for (const hotspot of ui.hotspots.querySelectorAll<HTMLElement>(".hotspot")) {
    hotspot.toggleAttribute("data-selected", Boolean(anchored && annotation.kind === "shape" &&
      hotspot.dataset.shapeIndex === String(annotation.shapeIndex)));
  }
  if (anchored && !annotation.id && annotation.kind !== "shape") {
    ui.dragBox.hidden = false;
    ui.dragBox.classList.toggle("draft-pin", annotation.kind === "pin");
    overlayGeometry(ui.dragBox, map, geometry(annotation), annotation.kind === "box");
  }
  if (!annotation) return;
  const editor = ui.annotationForm.getBoundingClientRect();
  ui.canvasBay.style.setProperty("--editor-height", `${editor.height}px`);
  const outer = ui.canvasBay.getBoundingClientRect();
  const canvas = ui.canvas.getBoundingClientRect();
  const x = anchored ? canvas.left - outer.left + canvas.width * annotation.xIn / map.widthIn : 8;
  const y = anchored ? canvas.top - outer.top + canvas.height * annotation.yIn / map.heightIn : 8;
  ui.annotationForm.style.left = `${clamp(x + 12, 8, Math.max(8, outer.width - editor.width - 8))}px`;
  ui.annotationForm.style.top = `${clamp(y + 10, 8, Math.max(8, outer.height - editor.height - 8))}px`;
}

function closeDraft(restoreFocus = true) {
  if (!draft) return;
  draft = null;
  ui.annotationForm.hidden = true;
  ui.dragBox.hidden = true;
  ui.dragBox.classList.remove("draft-pin");
  renderDraftGeometry();
  if (restoreFocus && editorReturnFocus?.isConnected) editorReturnFocus.focus({ preventScroll: true });
  editorReturnFocus = null;
}

function pointInCanvas(clientX: number, clientY: number, map: ShapeMap): Point {
  const { left, top, width, height } = ui.canvas.getBoundingClientRect();
  return {
    xIn: clamp((clientX - left) / width, 0, 1) * map.widthIn,
    yIn: clamp((clientY - top) / height, 0, 1) * map.heightIn,
  };
}

function draggedRect(origin: Point, end: Point): Geometry {
  return {
    xIn: Math.min(origin.xIn, end.xIn), yIn: Math.min(origin.yIn, end.yIn),
    wIn: Math.abs(origin.xIn - end.xIn), hIn: Math.abs(origin.yIn - end.yIn),
  };
}

function cancelDrag() {
  if (!drag) return;
  const { pointerId } = drag;
  drag = null;
  ui.dragBox.hidden = true;
  if (ui.canvas.hasPointerCapture(pointerId)) ui.canvas.releasePointerCapture(pointerId);
}

function renderQueue() {
  ui.openCount.textContent = `${relayItems().length} 待处理`;
  for (const control of ui.scopes) control.setAttribute("aria-pressed", String(control.dataset.scope === scope));
  ui.filter.value = filter;
  const annotations = state.annotations.filter((annotation) =>
    (scope === "all" || annotation.slideNumber === slideNumber) &&
    (filter === "all" || annotation.status === filter),
  ).sort((a, b) => a.slideNumber - b.slideNumber);
  if (!annotations.length) {
    const text = filter === "open" ? "没有待处理的批注。" : filter === "resolved" ? "没有已解决的批注。" : "还没有批注。";
    ui.list.replaceChildren(node("p", "queue-empty", text));
    renderControls();
    return;
  }
  const numbers = annotationNumbers();
  const rows = annotations.map((annotation) => {
    const row = node("article", "annotation-row");
    const jump = button("", "annotation-jump");
    const resolved = annotation.status === "resolved";
    const status = node("span", "badge badge-warn annotation-status", resolved ? "已解决" : "待处理");
    status.dataset.resolved = String(resolved);
    const page = String(annotation.slideNumber).padStart(2, "0");
    const shape = persistedShape(annotation);
    const location = `${annotation.xIn.toFixed(2)}, ${annotation.yIn.toFixed(2)}in`;
    const target = shape?.name || kinds[annotation.kind];
    const heading = `#${numbers.get(annotation.id)} · Slide ${page} · ${target} · ${location}`;
    jump.title = locationText(annotation);
    jump.append(node("span", "badge badge-meta annotation-heading", heading), status);
    jump.addEventListener("click", () => {
      selectedId = annotation.id;
      navigate(annotation.slideNumber, true);
      paintLinked();
      if (!ui.canvas.hidden) ui.canvas.scrollIntoView({ block: "nearest" });
    });
    const actions = node("div", "annotation-actions");
    const edit = button("编辑", "annotation-edit");
    edit.addEventListener("click", () => editAnnotation(annotation));
    const toggle = button(resolved ? "重新打开" : "标为已解决");
    toggle.addEventListener("click", () => {
      report(saveAnnotation({ ...annotation, status: resolved ? "open" : "resolved" }));
    });
    const remove = button("删除");
    remove.addEventListener("click", () => confirmDelete(annotation));
    actions.append(edit, toggle, remove);
    row.append(jump, node("p", "annotation-comment", annotation.comment));
    if (resolved && annotation.resolutionNote) {
      row.append(node("p", "annotation-location", `解决说明 · ${annotation.resolutionNote}`));
    }
    row.append(actions);
    linkEvents(row, annotation.id);
    return row;
  });
  ui.list.replaceChildren(...rows);
  renderControls();
  paintLinked();
}

function installAnnotations(annotations: Annotation[]) {
  const counts = new Map<number, number>();
  for (const annotation of annotations) {
    if (annotation.status === "open") counts.set(annotation.slideNumber, (counts.get(annotation.slideNumber) ?? 0) + 1);
  }
  state.annotations = annotations;
  for (const slide of state.slides) slide.openAnnotationCount = counts.get(slide.slideNumber) ?? 0;
  renderQueue();
  updateFilmstrip();
  renderOverlay();
}

function rounded(value: number) {
  return Math.round(value * 10_000) / 10_000;
}

function saveAnnotation(annotation: AnnotationInput, fromEditor = false) {
  const projectDir = currentPath();
  if (!projectDir || (fromEditor && staleLivePreview())) return Promise.resolve();
  return mutate("正在保存批注…", async () => {
    const result = await callTool<{ annotation: Annotation; annotations: Annotation[] }>("ui_save_annotation", {
      project_dir: projectDir,
      annotation: {
        ...(annotation.id ? { id: annotation.id } : {}),
        slideNumber: annotation.slideNumber,
        kind: annotation.kind,
        xIn: rounded(annotation.xIn),
        yIn: rounded(annotation.yIn),
        wIn: rounded(annotation.wIn ?? 0),
        hIn: rounded(annotation.hIn ?? 0),
        shapeIndex: annotation.shapeIndex ?? null,
        shapeName: annotation.shapeName ?? null,
        comment: annotation.comment,
        status: annotation.status,
      },
    });
    if (fromEditor) closeDraft();
    selectedId = result.annotation.id;
    installAnnotations(result.annotations);
    notice(annotation.status === "resolved" ? "批注已标为解决。" : "批注已保存。");
  });
}

function setDialogPathStatus(message: string) {
  ui.dialogPathStatus.textContent = message;
  ui.dialogPathStatus.hidden = !message;
}

async function pickWorkspacePath(control: HTMLButtonElement) {
  const input = control.parentElement?.querySelector("input");
  if (!input || dialogBusy || pickingPath) return;
  const mode = control.dataset.picker as PickerMode;
  const initialDir = (mode === "template" ? ui.projectDirInput.value.trim() : "") || state.activeProjectDir;
  const original = input.value;
  const action = dialogAction;
  const isCurrent = () => ui.dialog.open && dialogAction === action;
  pickingPath = true;
  control.setAttribute("aria-busy", "true");
  setDialogPathStatus("正在等待选择…");
  renderDialogControls();
  try {
    const result = await callTool<{ canceled: boolean; path: string | null; unsupported?: boolean }>("ui_pick_path", {
      mode, ...(initialDir ? { initial_dir: initialDir } : {}), title: pickerTitles[mode],
    }, 300_000);
    if (!isCurrent()) return;
    setDialogPathStatus(result.unsupported ? "当前环境无法打开 Windows 选择窗口，可以直接输入路径。" : "");
    if (!result.unsupported && !result.canceled && result.path && input.value === original) {
      input.value = result.path;
      input.focus();
    }
  } catch (error) {
    if (isCurrent()) setDialogPathStatus(`无法打开选择窗口，可以直接输入路径。 ${errorText(error)}`);
  } finally {
    pickingPath = false;
    control.removeAttribute("aria-busy");
    renderDialogControls();
  }
}

function setDialogDescription(description = "") {
  ui.dialogDescription.textContent = description;
  ui.dialogDescription.hidden = !description;
}

function prepareDialog(title: string, description?: string) {
  ui.dialogTitle.textContent = title;
  ui.dialogError.hidden = true;
  ui.dialogFields.replaceChildren();
  setDialogDescription(description);
  setDialogPathStatus("");
}

function openDialog(
  title: string,
  submit: string,
  fields: Array<{ name: string; label: string }>,
  action: (data: FormData) => Promise<void>,
  description?: string,
) {
  if (dialogBusy || ui.dialog.open) return;
  prepareDialog(title, description);
  dialogAction = action;
  ui.dialogSubmit.textContent = submit;
  ui.dialogTitle.hidden = false;
  ui.workspaceTabs.hidden = ui.workspaceFields.hidden = true;
  for (const field of fields) {
    const label = node("label", "", field.label);
    const input = node("input");
    input.name = field.name;
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    label.append(input);
    ui.dialogFields.append(label);
  }
  renderDialogControls();
  ui.dialog.showModal();
  (ui.dialogFields.querySelector("input") ?? ui.dialogCancel).focus();
}

function renderDialogControls() {
  ui.dialogClose.disabled = ui.dialogCancel.disabled = dialogBusy;
  ui.dialogSubmit.disabled = dialogBusy || (!ui.workspaceFields.hidden && pickingPath);
  for (const input of ui.dialogFields.querySelectorAll("input")) input.disabled = dialogBusy;
  for (const { control, panel } of Object.values(workspaceTabs)) {
    control.disabled = dialogBusy;
    panel.querySelector("fieldset")!.disabled = dialogBusy || ui.workspaceFields.hidden || panel.hidden;
  }
  for (const control of ui.pathPickers) control.disabled = pickingPath;
}

function submitWorkspace(tab: WorkspaceTab, data: FormData) {
  const value = (name: string) => String(data.get(name) ?? "").trim();
  if (tab === "open") {
    const workspaceFile = value("workspace_file");
    if (!/\.pptstudio\.json$/i.test(workspaceFile)) throw new Error("请选择或输入 .pptstudio.json 工作区文件的路径。");
    return mutate("正在打开工程…", async () => {
      const next = await callTool<ProjectState>("ui_open_workspace", { workspace_file: workspaceFile });
      installState(next);
      notice("工程已打开。");
    });
  }
  const title = value("title");
  const projectDir = value("project_dir");
  const templatePath = value("template_path");
  if (!title) throw new Error("请输入工程标题。");
  if (!projectDir) throw new Error("请输入新建工程的存放目录。");
  return mutate("正在新建工程…", async () => {
    const next = await callTool<ProjectState>("ui_create_project", {
      project_dir: projectDir, title, ...(templatePath ? { template_path: templatePath } : {}), aspect: value("aspect"),
    }, 180_000);
    installState(next);
    notice("工程已创建。");
  });
}

function selectWorkspaceTab(tab: WorkspaceTab) {
  const active = workspaceTabs[tab];
  for (const { control, panel } of Object.values(workspaceTabs)) {
    const selected = control === active.control;
    control.setAttribute("aria-selected", String(selected));
    control.tabIndex = selected ? 0 : -1;
    panel.hidden = !selected;
  }
  dialogAction = (data) => submitWorkspace(tab, data);
  ui.dialogSubmit.textContent = active.submit;
  ui.dialogError.hidden = true;
  setDialogPathStatus("");
  renderDialogControls();
}

function openWorkspaceDialog(tab: WorkspaceTab) {
  if (loading || busy || dialogBusy || ui.dialog.open) return;
  prepareDialog("打开或新建工程");
  ui.dialogForm.reset();
  ui.dialogTitle.hidden = true;
  ui.workspaceTabs.hidden = ui.workspaceFields.hidden = false;
  selectWorkspaceTab(tab);
  ui.dialog.showModal();
  workspaceTabs[tab].panel.querySelector("input")?.focus();
}

function confirmDelete(annotation: Annotation) {
  const projectDir = currentPath();
  if (!projectDir) return;
  openDialog("删除批注", "删除", [], () => mutate("正在删除批注…", async () => {
    const result = await callTool<{ deleted: boolean; annotations: Annotation[] }>("ui_delete_annotation", {
      project_dir: projectDir, annotation_id: annotation.id,
    });
    if (draft?.annotation.id === annotation.id) closeDraft(false);
    if (selectedId === annotation.id) selectedId = "";
    installAnnotations(result.annotations);
    notice(result.deleted ? "批注已删除。" : "该批注已被移除。");
  }), `删除第 ${annotation.slideNumber} 页的这条批注？`);
}

function openCapture() {
  const projectDir = currentPath();
  if (!projectDir || historical() || staleLivePreview()) return;
  openDialog("拍快照", "拍快照", [{ name: "note", label: "版本备注（可选）" }], (data) => {
    if (staleLivePreview()) throw new Error("请先全量验片，再拍快照。");
    const note = String(data.get("note") ?? "").trim();
    return mutate("正在保存快照…", async () => {
      const { snapshot } = await callTool<{ snapshot: Snapshot }>("ui_create_snapshot", {
        project_dir: projectDir, ...(note ? { note } : {}),
      }, 180_000);
      notice(`已保存快照 ${snapshot.id}。${snapshot.changedSlides.length} 页有变动。`);
      await refreshState(projectDir, snapshot.id, slideNumber);
    });
  });
}

function toggleMilestone() {
  const projectDir = currentPath();
  const snapshot = state.snapshots.find((item) => item.id === state.selectedSnapshotId);
  if (!projectDir || !snapshot) return;
  report(mutate("正在更新里程碑…", async () => {
    const result = await callTool<{ snapshot: Snapshot; snapshots: Snapshot[] }>("ui_toggle_milestone", {
      project_dir: projectDir, snapshot_id: snapshot.id, milestone: !snapshot.milestone,
    });
    state.snapshots = result.snapshots;
    renderToolbar();
    populateCompare();
    const updated = result.snapshot;
    const status = updated.milestone ? "已标记里程碑。" : "已取消里程碑。";
    const remaining = updated.deckFile
      ? updated.gitCommit ? "可恢复 .pptx 与源码。" : "可恢复 .pptx。"
      : updated.gitCommit ? "可恢复源码。" : "此快照没有可恢复的工程文件。";
    notice(`${status}${remaining}${updated.deckFile ? "" : "此快照已无可恢复的 .pptx。"}`);
  }));
}

function confirmRestore() {
  const projectDir = currentPath();
  const snapshot = state.snapshots.find((item) => item.id === state.selectedSnapshotId);
  if (!projectDir || !snapshot) return;
  const available = [
    snapshot.deckFile ? ".pptx" : "",
    snapshot.gitCommit ? "源码" : "",
  ].filter(Boolean).join("与");
  if (!available) return;
  const restore = (forceTarget = false): Promise<void> => mutate("正在恢复快照…", async () => {
    let result: RestoreResult;
    try {
      result = await callTool<RestoreResult>("ui_restore_snapshot", {
        project_dir: projectDir, snapshot_id: snapshot.id, ...(forceTarget ? { force_target: true } : {}),
      }, 180_000);
    } catch (error) {
      const message = errorText(error);
      if (forceTarget || !message.includes("DECK_TARGET_MISMATCH")) throw error;
      ui.dialogTitle.textContent = snapshot.deckFile ? "确认恢复到当前绑定的 .pptx" : "确认继续恢复源码";
      ui.dialogSubmit.textContent = snapshot.deckFile ? "覆盖并恢复" : "恢复源码";
      const effect = snapshot.deckFile ? "继续将覆盖当前绑定的 .pptx。" : "继续将恢复快照中的源码。";
      setDialogDescription(
        `快照 ${snapshot.id} 记录的 .pptx 路径与工程当前绑定的路径不同。${effect}\n\n${message}`,
      );
      dialogAction = () => restore(true);
      notice("");
      return;
    }
    compare = false;
    if (state.project) state.project.previewStale = result.previewStale ?? true;
    let message = "此次恢复未写入 .pptx 或源码。";
    if (result.restoredDeck && result.restoredSources) {
      message = "已恢复 .pptx 与源码。";
    } else if (result.restoredDeck) {
      message = snapshot.gitCommit ? "已恢复 .pptx，源码未恢复。" : "已恢复 .pptx。";
    } else if (result.restoredSources) {
      message = snapshot.deckFile ? "已恢复源码，.pptx 未恢复。"
        : "已恢复源码，快照未保留 .pptx。请重新构建后进行全量验片。";
    }
    notice(message);
    await refreshState(projectDir, undefined, slideNumber);
  });
  openDialog("恢复快照", "恢复工程", [], () => restore(),
    `恢复 ${snapshot.id} 将覆盖当前工程中的${available}。`);
}

function verify(page?: number) {
  const projectDir = currentPath();
  if (!projectDir || historical() || (page && staleLivePreview())) return;
  report(mutate(page ? `正在刷新第 ${page} 页…` : "正在全量验片…", async () => {
    const result = await callTool<{ ok: boolean; visualVerified: boolean; previewPublished: boolean; stdout?: string }>("ui_verify_slides", {
      project_dir: projectDir, ...(page ? { slides: [page] } : {}),
    }, 300_000);
    if (!result.ok) {
      const details = result.stdout?.trim().slice(-700);
      throw new Error(`验片失败。${details ? `\n${details}` : ""}`);
    }
    if (result.visualVerified === false) {
      notice("仅完成 OPC 校验（未导出视觉预览）");
    } else if (result.visualVerified === true && result.previewPublished === true) {
      notice(page ? `第 ${page} 页已刷新。` : "全量验片已完成，预览已更新。");
    } else {
      notice("验片已完成，预览未确认更新。");
    }
    await refreshState(projectDir, undefined, page ?? slideNumber);
  }, page ? "刷新中" : "验片中"));
}

function setApproval(approved: boolean) {
  const projectDir = currentPath();
  const slide = currentSlide();
  if (!projectDir || !slide) return;
  report(mutate("正在保存审批…", async () => {
    const { approvedSlides } = await callTool<{ approvedSlides: number[] }>("ui_set_slide_approval", {
      project_dir: projectDir, slide_number: slide.slideNumber, approved,
    });
    if (state.project) state.project.approvedSlides = approvedSlides;
    const approvedSet = new Set(approvedSlides);
    for (const item of state.slides) item.approved = approvedSet.has(item.slideNumber);
    updateFilmstrip();
    notice(approved ? `第 ${slide.slideNumber} 页已标记通过。` : `已取消第 ${slide.slideNumber} 页审批。`);
  }));
}

function inlineCode(text: string) {
  const singleLine = text.replace(/[\r\n]+/g, " ");
  const fences = singleLine.match(/`+/g) ?? [];
  const fence = "`".repeat(Math.max(0, ...fences.map((value) => value.length)) + 1);
  return `${fence} ${singleLine} ${fence}`;
}

function relayMarkdown(projectDir: string, items: Annotation[]) {
  const pages = new Map<number, Annotation[]>();
  for (const item of items) {
    const annotations = pages.get(item.slideNumber) ?? [];
    annotations.push(item);
    pages.set(item.slideNumber, annotations);
  }
  const lines = [
    "# Diapo PPT Studio 审片修改",
    "",
    `- 工程路径 ${inlineCode(projectDir)}`,
    "",
    "请在该工程中按页处理以下待办，重新构建并验片，完成后更新对应批注状态。",
  ];
  for (const [page, annotations] of [...pages].sort(([a], [b]) => a - b)) {
    lines.push("", `## 第 ${page} 页`);
    for (const item of annotations) {
      const shape = persistedShape(item);
      lines.push("", `- 批注 ${inlineCode(item.id)} · ${kinds[item.kind]}`);
      if (shape) lines.push(`  - 命中形状 ${inlineCode(shapeName(shape))}`);
      else lines.push("  - 命中形状 无");
      const rect = geometry(item);
      const location = `xIn=${rect.xIn.toFixed(4)}, yIn=${rect.yIn.toFixed(4)}`;
      const size = item.kind === "pin" ? "" : `, wIn=${rect.wIn.toFixed(4)}, hIn=${rect.hIn.toFixed(4)}`;
      lines.push(`  - 位置（英寸） ${inlineCode(location + size)}`);
      lines.push("  - 修改意见");
      for (const line of item.comment.split(/\r?\n/)) lines.push(`    > ${line}`);
    }
  }
  return lines.join("\n");
}

async function relay(kind: "send" | "context") {
  const projectDir = currentPath();
  const items = relayItems();
  if (!projectDir || relaying || loading || busy || !items.length || !relayCapabilities()[kind]) return;
  relaying = true;
  renderControls();
  try {
    const content = [{ type: "text" as const, text: relayMarkdown(projectDir, items) }];
    if (kind === "send") {
      const result = await app.sendMessage({ role: "user", content });
      if (result.isError) throw new Error("宿主未接受发送请求，请重试。");
      notice(`已向对话发送 ${items.length} 条待处理批注。`);
    } else {
      await app.updateModelContext({ content });
      notice(`已将 ${items.length} 条待处理批注挂到下条消息。`);
    }
  } finally {
    relaying = false;
    renderControls();
  }
}

const systemTheme = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => (document.documentElement.dataset.theme ?? (systemTheme.matches ? "dark" : "light")) === "dark";
const hostVariables = new Set<string>();

function renderThemeToggle() {
  const dark = isDark();
  const label = dark ? "切换为浅色主题" : "切换为深色主题";
  ui.themeToggle.querySelector("use")?.setAttribute("href", dark ? "#icon-sun" : "#icon-moon");
  ui.themeToggle.setAttribute("aria-label", label);
  ui.themeToggle.title = label;
}

function applyContext(context?: HostContext, changes = context) {
  if (!context || !changes) return;
  const root = document.documentElement;
  if (changes.theme && changes.theme !== root.dataset.hostTheme) {
    for (const variable of hostVariables) root.style.removeProperty(variable);
    hostVariables.clear();
    root.dataset.hostTheme = changes.theme;
  }
  if (changes.styles?.variables) {
    applyHostStyleVariables(changes.styles.variables);
    for (const variable of Object.keys(changes.styles.variables)) hostVariables.add(variable);
  }
  if (changes.theme) {
    applyDocumentTheme(changes.theme);
    renderThemeToggle();
  }
  const integration = context["com.google.antigravity/ui"] as Record<string, unknown> | undefined;
  const entrypoint = context.entrypoint ?? integration?.entrypoint;
  const entryType = typeof entrypoint === "object" && entrypoint !== null && "type" in entrypoint
    ? entrypoint.type : entrypoint;
  globalView = context.displayMode === "fullscreen" ||
    [context.view, context.entrypointType, integration?.type, entryType].includes("global");
  noConversation = context.hasConversation === false || integration?.hasConversation === false;
  renderControls();
}

function flushEntry() {
  if (!pendingEntry || !ready || busy || ui.dialog.open || dialogBusy) return;
  const { projectDir, focus } = pendingEntry;
  pendingEntry = null;
  notice("");
  void refreshState(projectDir, undefined, focus);
}

app.ontoolinput = ({ arguments: args }) => {
  entryInput = {
    projectDir: typeof args?.project_dir === "string" ? args.project_dir : undefined,
    focus: typeof args?.slide_number === "number" ? args.slide_number : undefined,
  };
};
app.ontoolresult = (result) => {
  let entry = entryInput;
  try {
    const initial = unpack<Partial<ProjectState>>(result);
    entry = {
      projectDir: initial.project?.projectDir ?? entryInput.projectDir ?? initial.activeProjectDir ?? undefined,
      focus: initial.focusSlideNumber ?? entryInput.focus,
    };
  } catch {
    // The entrypoint can still be reopened from its input or the active project.
  }
  pendingEntry = entry;
  flushEntry();
};
app.onhostcontextchanged = (context) => applyContext(app.getHostContext() ?? context, context);

renderThemeToggle();
systemTheme.addEventListener("change", renderThemeToggle);
ui.themeToggle.addEventListener("click", () => {
  applyDocumentTheme(isDark() ? "light" : "dark");
  renderThemeToggle();
});
ui.project.addEventListener("change", () => {
  if (!ui.project.value) return;
  notice("");
  void refreshState(ui.project.value);
});
ui.snapshot.addEventListener("change", () => {
  notice("");
  void refreshState(currentPath(), ui.snapshot.value || undefined, slideNumber);
});
ui.workspaceTrigger.addEventListener("click", () => openWorkspaceDialog("open"));
ui.emptyOpen.addEventListener("click", () => openWorkspaceDialog("open"));
ui.emptyCreate.addEventListener("click", () => openWorkspaceDialog("create"));
ui.capture.addEventListener("click", openCapture);
ui.milestone.addEventListener("click", toggleMilestone);
ui.restore.addEventListener("click", confirmRestore);
ui.verifyPage.addEventListener("click", () => verify(slideNumber));
ui.verifyAll.addEventListener("click", () => verify());
ui.verifyStale.addEventListener("click", () => verify());
ui.approval.addEventListener("change", () => setApproval(ui.approval.checked));
element("dismiss").addEventListener("click", () => notice(""));
ui.retry.addEventListener("click", () => {
  const action = retryAction;
  notice("");
  action?.();
});
ui.retryShapes.addEventListener("click", loadShapes);

ui.compareToggle.addEventListener("click", () => {
  compare = !compare;
  if (compare) ui.wipe.value = "50";
  cancelDrag();
  closeDraft(false);
  populateCompare();
  loadStage();
  renderControls();
});
ui.beforeVersion.addEventListener("change", () => {
  beforeId = ui.beforeVersion.value;
  ui.wipe.value = "50";
  loadStage();
});
ui.wipe.addEventListener("input", renderWipe);
ui.showBefore.addEventListener("click", () => {
  ui.wipe.value = "100";
  renderWipe();
});
ui.showAfter.addEventListener("click", () => {
  ui.wipe.value = "0";
  renderWipe();
});
ui.splitBar.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  wipePointer = event.pointerId;
  ui.canvas.setPointerCapture(event.pointerId);
});
ui.canvas.addEventListener("pointermove", (event) => {
  if (event.pointerId !== wipePointer) return;
  const bounds = ui.canvas.getBoundingClientRect();
  ui.wipe.value = String(Math.round(clamp((event.clientX - bounds.left) / bounds.width * 100, 0, 100)));
  renderWipe();
});
function endWipe(event: PointerEvent) {
  if (event.pointerId !== wipePointer) return;
  wipePointer = null;
  renderWipe();
}
ui.canvas.addEventListener("pointerup", endWipe);
ui.canvas.addEventListener("pointercancel", endWipe);
ui.canvas.addEventListener("lostpointercapture", endWipe);

for (const control of ui.modes) {
  control.addEventListener("click", () => {
    mode = control.dataset.mode as Mode;
    cancelDrag();
    closeDraft(false);
    renderControls();
    renderOverlay();
    renderStageHint();
  });
}

ui.canvas.addEventListener("pointerdown", (event) => {
  const map = shapes;
  if (!map || !canAnnotate() || !event.isPrimary || event.button !== 0 ||
      (event.target instanceof Element && event.target.closest(".marker")) || mode === "browse") return;
  if (draft) closeDraft(false);
  const origin = pointInCanvas(event.clientX, event.clientY, map);
  drag = { pointerId: event.pointerId, origin, clientX: event.clientX, clientY: event.clientY };
  ui.canvas.setPointerCapture(event.pointerId);
});
ui.canvas.addEventListener("pointermove", (event) => {
  if (!drag || event.pointerId !== drag.pointerId || !shapes || mode !== "box") return;
  const end = pointInCanvas(event.clientX, event.clientY, shapes);
  ui.dragBox.hidden = false;
  overlayGeometry(ui.dragBox, shapes, draggedRect(drag.origin, end), true);
});
ui.canvas.addEventListener("pointerup", (event) => {
  const map = shapes;
  if (!drag || event.pointerId !== drag.pointerId || !map) return;
  const { origin, clientX, clientY } = drag;
  cancelDrag();
  const dx = Math.abs(event.clientX - clientX);
  const dy = Math.abs(event.clientY - clientY);
  if (mode === "pin" && dx < 6 && dy < 6) {
    const rect = { ...pointInCanvas(event.clientX, event.clientY, map), wIn: 0, hIn: 0 };
    newDraft("pin", rect, shapeHits(map, rect, "pin").slice(0, 1));
  } else if (mode === "box" && dx >= 6 && dy >= 6) {
    const rect = draggedRect(origin, pointInCanvas(event.clientX, event.clientY, map));
    newDraft("box", rect, shapeHits(map, rect, "box"));
  }
});
ui.canvas.addEventListener("pointercancel", cancelDrag);
ui.canvas.addEventListener("lostpointercapture", cancelDrag);
const editorObserver = new ResizeObserver(() => requestAnimationFrame(renderDraftGeometry));
editorObserver.observe(ui.canvasBay);
editorObserver.observe(ui.annotationForm);

ui.editorClose.addEventListener("click", () => closeDraft());
ui.annotationForm.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !busy) {
    event.preventDefault();
    closeDraft();
  }
});
ui.annotationForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!draft || busy || loading || staleLivePreview()) return;
  const comment = ui.comment.value.trim();
  if (!comment) {
    ui.comment.focus();
    return;
  }
  report(saveAnnotation({ ...draft.annotation, comment }, true));
});

function movePage(offset: number) {
  const index = state.slides.findIndex((slide) => slide.slideNumber === slideNumber);
  const next = state.slides[index + offset];
  if (next) navigate(next.slideNumber);
}

ui.previous.addEventListener("click", () => movePage(-1));
ui.next.addEventListener("click", () => movePage(1));
new ResizeObserver(() => requestAnimationFrame(revealActiveThumb)).observe(ui.filmstrip);
ui.filmstrip.addEventListener("keydown", (event) => {
  if (["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"].includes(event.key)) {
    event.preventDefault();
    movePage(["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1);
    thumbs.get(slideNumber)?.control.focus({ preventScroll: true });
  }
});
for (const control of ui.scopes) {
  control.addEventListener("click", () => {
    scope = control.dataset.scope as typeof scope;
    renderQueue();
  });
}
ui.filter.addEventListener("change", () => {
  filter = ui.filter.value as typeof filter;
  renderQueue();
});
ui.send.addEventListener("click", () => report(relay("send")));
ui.context.addEventListener("click", () => report(relay("context")));

for (const tab of ["open", "create"] as const) {
  const { control } = workspaceTabs[tab];
  control.addEventListener("click", () => {
    if (control.getAttribute("aria-selected") !== "true") selectWorkspaceTab(tab);
  });
  control.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "open" : event.key === "End" ? "create" : tab === "open" ? "create" : "open";
    workspaceTabs[next].control.click();
    workspaceTabs[next].control.focus();
  });
}
for (const control of ui.pathPickers) {
  control.addEventListener("click", () => void pickWorkspacePath(control));
}
ui.dialogClose.addEventListener("click", () => ui.dialog.close());
ui.dialogCancel.addEventListener("click", () => ui.dialog.close());
ui.dialog.addEventListener("cancel", (event) => { if (dialogBusy) event.preventDefault(); });
ui.dialog.addEventListener("close", () => {
  if (ui.dialog.open) return;
  dialogAction = null;
  flushEntry();
});
ui.dialogForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!dialogAction || ui.dialogSubmit.disabled) return;
  const action = dialogAction;
  const data = new FormData(ui.dialogForm);
  ui.dialogError.hidden = true;
  dialogBusy = true;
  renderDialogControls();
  try {
    await action(data);
    if (dialogAction === action) ui.dialog.close();
  } catch (error) {
    ui.dialogError.textContent = errorText(error);
    ui.dialogError.hidden = false;
    notice("");
  } finally {
    dialogBusy = false;
    renderDialogControls();
    if (ui.dialog.open && dialogAction !== action) ui.dialogCancel.focus();
    flushEntry();
  }
});

async function connect() {
  try {
    await app.connect();
    ready = true;
    applyContext(app.getHostContext());
    projectEmpty();
    if (pendingEntry) flushEntry();
    else await refreshState(entryInput.projectDir, undefined, entryInput.focus);
  } catch (error) {
    connectFailed = true;
    projectEmpty();
    notice(`连接 Antigravity 失败。${errorText(error)}`, true);
  }
}

void connect();
