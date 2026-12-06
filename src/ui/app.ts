import { App, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";

type ToolResult = Awaited<ReturnType<App["callServerTool"]>>;
type HostContext = NonNullable<ReturnType<App["getHostContext"]>>;
type Mode = "browse" | "pin" | "box";
type AnnotationStatus = "open" | "resolved";
type ThemeSetting = "auto" | "light" | "dark";
type LanguageSetting = "auto" | "zh-CN" | "en";
type ResolvedLanguage = "zh-CN" | "en";
type AspectSetting = "16:9" | "4:3";
type RelayStage = "drafting" | "building" | "iterating" | "ready";
type BusyActivity = "working" | "refreshing" | "verifying";

type StudioSettings = {
  version: number;
  theme: ThemeSetting;
  language: LanguageSetting;
  defaultAspect: AspectSetting;
  defaultProjectsDir: string;
  retentionCount: number;
  verifyWidth: number;
};
type SettingsPatch = Partial<Omit<StudioSettings, "version">>;
type DoctorCheck = { name: string; ok: boolean; detail: string };
type DoctorResult = { ok: boolean; pluginRoot?: string; dataDir?: string; checks: DoctorCheck[] };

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
  relay?: { stage?: RelayStage };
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
  settings?: Partial<StudioSettings>;
};
type Draft = { annotation: AnnotationInput; hits: ShapeRef[] };
type Drag = { pointerId: number; origin: Point; clientX: number; clientY: number };
type WorkspaceTab = "open" | "create";
type PickerMode = "workspace" | "folder" | "template";
type RestoreResult = { restoredDeck: boolean; restoredSources: boolean; previewStale: boolean };
type Entry = { projectDir?: string; focus?: number };

const defaultSettings: StudioSettings = {
  version: 1,
  theme: "auto",
  language: "auto",
  defaultAspect: "16:9",
  defaultProjectsDir: "",
  retentionCount: 5,
  verifyWidth: 1600,
};

const staticMessages: Record<ResolvedLanguage, Record<string, string>> = {
  "zh-CN": {
    "topbar.settings": "设置",
    "topbar.openOrNew": "打开 / 新建",
    "project.cardAria": "工程与版本",
    "project.selectAria": "工程",
    "project.versionAria": "版本",
    "toolbar.snapshot": "快照",
    "toolbar.milestone": "里程碑",
    "toolbar.restore": "恢复",
    "toolbar.refreshSlide": "刷新本页",
    "toolbar.verifyAll": "全量验片",
    "common.retry": "重试",
    "common.browse": "浏览",
    "common.cancel": "取消",
    "common.confirm": "确认",
    "notice.dismiss": "关闭提示",
    "workspace.open": "打开工程",
    "workspace.create": "新建工程",
    "workspace.tabsAria": "工程操作",
    "workspace.fileLabelPrefix": "工作区文件（",
    "workspace.fileLabelSuffix": "）",
    "workspace.filePlaceholder": "选择或输入文件路径",
    "workspace.pickFile": "选择文件",
    "workspace.titleLabel": "工程标题",
    "workspace.titlePlaceholder": "毕业设计答辩汇报",
    "workspace.dirLabel": "存放目录",
    "workspace.dirPlaceholder": "选择或输入目录路径",
    "workspace.templateLabel": "绑定模板（可选）",
    "workspace.pickTemplate": "选模板",
    "workspace.templateHintPrefix": "模板副本会自动保存到工程的 ",
    "workspace.templateHintSuffix": " 目录。",
    "workspace.aspectLabel": "画幅",
    "stage.title": "审片画布",
    "stage.modesAria": "画布交互模式",
    "stage.modeBrowse": "形状热区",
    "stage.modePin": "插图钉",
    "stage.modeBox": "框选区域",
    "stage.compare": "对比版本",
    "stage.before": "修改前",
    "stage.after": "修改后",
    "stage.showBeforeTitle": "只显示修改前版本",
    "stage.showAfterTitle": "只显示修改后版本",
    "stage.wipeAria": "修改前版本的显示比例",
    "stage.previewStaleText": "已恢复历史快照，预览尚未同步。请先全量验片，再添加批注或拍快照。",
    "stage.verifyNow": "立即验片",
    "stage.verifyNowAria": "立即全量验片",
    "stage.retryShapes": "重试加载形状",
    "editor.closeAria": "关闭批注编辑器",
    "editor.commentLabel": "修改意见",
    "editor.commentPlaceholder": "描述需要调整的内容…",
    "editor.save": "保存批注",
    "film.title": "幻灯片",
    "film.prev": "上一页",
    "film.next": "下一页",
    "queue.title": "批注队列",
    "queue.scopeAria": "批注页范围",
    "queue.scopePage": "当前页",
    "queue.scopeAll": "全部页",
    "queue.filterAria": "批注状态",
    "queue.statusOpen": "待处理",
    "queue.statusResolved": "已解决",
    "queue.statusAll": "全部状态",
    "relay.context": "挂到下条消息",
    "dialog.closeAria": "关闭弹窗",
    "settings.title": "设置",
    "settings.closeAria": "关闭设置",
    "settings.appearanceHeading": "外观与语言",
    "settings.themeLabel": "主题",
    "settings.themeAuto": "跟随宿主",
    "settings.themeLight": "浅色",
    "settings.themeDark": "深色",
    "settings.languageLabel": "语言",
    "settings.languageAuto": "自动",
    "settings.languageHint": "自动模式会优先跟随宿主与浏览器语言；非中英文自动回退英文。",
    "settings.projectHeading": "默认工程偏好",
    "settings.defaultDirLabel": "默认工程目录",
    "settings.defaultDirPlaceholder": "留空则使用当前活动目录",
    "settings.defaultDirHint": "AI 新建工程未指定路径时的默认存放目录，也用作侧边栏文件选择器的起始路径。",
    "settings.clearDir": "清除默认目录",
    "settings.defaultAspectLabel": "默认画幅",
    "settings.snapshotHeading": "快照与验片",
    "settings.retentionLabel": "自动备份保留数",
    "settings.retentionHint": "已标记为里程碑的快照不会被自动清理。",
    "settings.verifyWidthLabel": "验片预览分辨率",
    "settings.doctorHeading": "环境自检",
    "settings.doctorRun": "检查环境",
    "settings.doctorSetup": "初始化 Python",
    "settings.done": "完成",
  },
  en: {
    "topbar.settings": "Settings",
    "topbar.openOrNew": "Open / New",
    "project.cardAria": "Project and versions",
    "project.selectAria": "Project",
    "project.versionAria": "Version",
    "toolbar.snapshot": "Snapshot",
    "toolbar.milestone": "Milestone",
    "toolbar.restore": "Restore",
    "toolbar.refreshSlide": "Refresh Slide",
    "toolbar.verifyAll": "Verify All",
    "common.retry": "Retry",
    "common.browse": "Browse",
    "common.cancel": "Cancel",
    "common.confirm": "Confirm",
    "notice.dismiss": "Dismiss notice",
    "workspace.open": "Open Project",
    "workspace.create": "New Project",
    "workspace.tabsAria": "Project actions",
    "workspace.fileLabelPrefix": "Workspace file (",
    "workspace.fileLabelSuffix": ")",
    "workspace.filePlaceholder": "Browse or enter file path",
    "workspace.pickFile": "Browse",
    "workspace.titleLabel": "Project Title",
    "workspace.titlePlaceholder": "Thesis Defense Deck",
    "workspace.dirLabel": "Project Folder",
    "workspace.dirPlaceholder": "Browse or enter folder path",
    "workspace.templateLabel": "Template (Optional)",
    "workspace.pickTemplate": "Choose",
    "workspace.templateHintPrefix": "A copy of the template is saved in the project's ",
    "workspace.templateHintSuffix": " folder.",
    "workspace.aspectLabel": "Aspect Ratio",
    "stage.title": "Review Stage",
    "stage.modesAria": "Canvas interaction mode",
    "stage.modeBrowse": "Shapes",
    "stage.modePin": "Pin",
    "stage.modeBox": "Box",
    "stage.compare": "Compare",
    "stage.before": "Before",
    "stage.after": "After",
    "stage.showBeforeTitle": "Show before version only",
    "stage.showAfterTitle": "Show after version only",
    "stage.wipeAria": "Before version reveal percentage",
    "stage.previewStaleText": "Restored from a snapshot — previews are out of sync. Run Verify All before annotating or taking a snapshot.",
    "stage.verifyNow": "Verify Now",
    "stage.verifyNowAria": "Run full verification now",
    "stage.retryShapes": "Retry Shapes",
    "editor.closeAria": "Close note editor",
    "editor.commentLabel": "Feedback",
    "editor.commentPlaceholder": "Describe what needs to change…",
    "editor.save": "Save Note",
    "film.title": "Slides",
    "film.prev": "Previous slide",
    "film.next": "Next slide",
    "queue.title": "Review Queue",
    "queue.scopeAria": "Annotation slide scope",
    "queue.scopePage": "This Slide",
    "queue.scopeAll": "All Slides",
    "queue.filterAria": "Annotation status",
    "queue.statusOpen": "Open",
    "queue.statusResolved": "Resolved",
    "queue.statusAll": "All",
    "relay.context": "Attach to Next",
    "dialog.closeAria": "Close dialog",
    "settings.title": "Settings",
    "settings.closeAria": "Close settings",
    "settings.appearanceHeading": "Appearance & Language",
    "settings.themeLabel": "Theme",
    "settings.themeAuto": "System",
    "settings.themeLight": "Light",
    "settings.themeDark": "Dark",
    "settings.languageLabel": "Language",
    "settings.languageAuto": "Auto",
    "settings.languageHint": "Auto follows host and browser locale, falling back to English for other languages.",
    "settings.projectHeading": "Default Project Preferences",
    "settings.defaultDirLabel": "Default Projects Folder",
    "settings.defaultDirPlaceholder": "Leave blank to use active folder",
    "settings.defaultDirHint": "Default folder when AI creates a project without a path, and starting folder for the file picker.",
    "settings.clearDir": "Clear default folder",
    "settings.defaultAspectLabel": "Default Aspect Ratio",
    "settings.snapshotHeading": "Snapshots & Verification",
    "settings.retentionLabel": "Auto-backup Retention",
    "settings.retentionHint": "Pinned milestone snapshots are never pruned.",
    "settings.verifyWidthLabel": "Preview Resolution",
    "settings.doctorHeading": "Environment Check",
    "settings.doctorRun": "Run Check",
    "settings.doctorSetup": "Setup Python",
    "settings.done": "Done",
  },
};

const dateFormatters: Record<ResolvedLanguage, Intl.DateTimeFormat> = {
  "zh-CN": new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }),
  en: new Intl.DateTimeFormat("en-US", {
    month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }),
};

const relayStageLabels: Record<ResolvedLanguage, Record<RelayStage, string>> = {
  "zh-CN": { drafting: "起草中", building: "构建中", iterating: "迭代中", ready: "已就绪" },
  en: { drafting: "Drafting", building: "Building", iterating: "Iterating", ready: "Ready" },
};

const annotationKinds: Record<ResolvedLanguage, Record<AnnotationInput["kind"], string>> = {
  "zh-CN": { pin: "图钉", box: "区域", shape: "形状" },
  en: { pin: "Pin", box: "Box", shape: "Shape" },
};

const pickerTitlesByLang: Record<ResolvedLanguage, Record<PickerMode | "settingsFolder", string>> = {
  "zh-CN": {
    workspace: "选择 Diapo PPT Studio 工作区文件",
    folder: "选择新建工程存放目录",
    template: "选择 .pptx / .potx 模板文件",
    settingsFolder: "选择默认工程存放目录",
  },
  en: {
    workspace: "Select Diapo PPT Studio Workspace File",
    folder: "Select Folder for New Project",
    template: "Select .pptx / .potx Template File",
    settingsFolder: "Select Default Projects Folder",
  },
};

const doctorCheckLabels: Record<ResolvedLanguage, Record<string, string>> = {
  "zh-CN": {
    python_venv: "Python 运行环境",
    headless_browser: "无头浏览器",
    powerpoint_com: "PowerPoint COM",
    git: "Git 版本控制",
  },
  en: {
    python_venv: "Python Runtime",
    headless_browser: "Headless Browser",
    powerpoint_com: "PowerPoint COM",
    git: "Git",
  },
};

const busyActivityLabels: Record<ResolvedLanguage, Record<BusyActivity, string>> = {
  "zh-CN": { working: "处理中", refreshing: "刷新中", verifying: "验片中" },
  en: { working: "Working", refreshing: "Refreshing", verifying: "Verifying" },
};

function detectBrowserLanguage(localeHint?: string): ResolvedLanguage {
  const candidates: string[] = [];
  if (typeof localeHint === "string" && localeHint.trim()) {
    candidates.push(localeHint);
  }
  if (Array.isArray(navigator.languages)) {
    candidates.push(...navigator.languages);
  }
  if (typeof navigator.language === "string" && navigator.language.trim()) {
    candidates.push(navigator.language);
  }
  const primary = candidates.find((tag) => typeof tag === "string" && tag.trim().length > 0)?.trim().toLowerCase() ?? "";
  if (primary.startsWith("zh")) return "zh-CN";
  if (primary.startsWith("en")) return "en";
  return "en";
}

function resolveLanguage(setting: LanguageSetting, localeHint?: string): ResolvedLanguage {
  if (setting === "zh-CN" || setting === "en") return setting;
  return detectBrowserLanguage(localeHint);
}

function normalizeSettings(input?: Partial<StudioSettings> | null): StudioSettings {
  const theme: ThemeSetting = input?.theme === "light" || input?.theme === "dark" || input?.theme === "auto"
    ? input.theme : defaultSettings.theme;
  const language: LanguageSetting = input?.language === "zh-CN" || input?.language === "en" || input?.language === "auto"
    ? input.language : defaultSettings.language;
  const defaultAspect: AspectSetting = input?.defaultAspect === "4:3" || input?.defaultAspect === "16:9"
    ? input.defaultAspect : defaultSettings.defaultAspect;
  const defaultProjectsDir = typeof input?.defaultProjectsDir === "string"
    ? input.defaultProjectsDir.trim() : defaultSettings.defaultProjectsDir;
  const retentionCount = typeof input?.retentionCount === "number" && Number.isInteger(input.retentionCount) &&
    input.retentionCount >= 1 && input.retentionCount <= 50
    ? input.retentionCount : defaultSettings.retentionCount;
  const verifyWidth = typeof input?.verifyWidth === "number" && Number.isInteger(input.verifyWidth) &&
    input.verifyWidth >= 640 && input.verifyWidth <= 3840
    ? input.verifyWidth : defaultSettings.verifyWidth;
  return {
    version: typeof input?.version === "number" ? input.version : defaultSettings.version,
    theme,
    language,
    defaultAspect,
    defaultProjectsDir,
    retentionCount,
    verifyWidth,
  };
}

let settings: StudioSettings = { ...defaultSettings };
let settingsLoaded = false;
let hostTheme: "light" | "dark" | null = null;
let hostLocale: string | undefined;
let activeLang: ResolvedLanguage = resolveLanguage(settings.language, hostLocale);

const isZh = () => activeLang === "zh-CN";
const t = (key: string) => staticMessages[activeLang][key] ?? staticMessages["zh-CN"][key] ?? key;

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing UI element: ${id}`);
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
  settingsTrigger: element<HTMLButtonElement>("settings-trigger"),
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
  settingsDialog: element<HTMLDialogElement>("settings-dialog"),
  settingsClose: element<HTMLButtonElement>("settings-close"),
  settingsDone: element<HTMLButtonElement>("settings-done"),
  settingsSaveStatus: element("settings-save-status"),
  settingsError: element("settings-error"),
  settingsThemeButtons: Array.from(document.querySelectorAll<HTMLButtonElement>("[data-setting-theme]")),
  settingsLanguageButtons: Array.from(document.querySelectorAll<HTMLButtonElement>("[data-setting-language]")),
  settingsAspectButtons: Array.from(document.querySelectorAll<HTMLButtonElement>("[data-setting-aspect]")),
  settingsRetentionButtons: Array.from(document.querySelectorAll<HTMLButtonElement>("[data-setting-retention]")),
  settingsWidthButtons: Array.from(document.querySelectorAll<HTMLButtonElement>("[data-setting-verify-width]")),
  settingsProjectsDir: element<HTMLInputElement>("settings-projects-dir"),
  settingsBrowseDir: element<HTMLButtonElement>("settings-browse-dir"),
  settingsClearDir: element<HTMLButtonElement>("settings-clear-dir"),
  settingsDirStatus: element("settings-dir-status"),
  doctorRun: element<HTMLButtonElement>("doctor-run"),
  doctorSetup: element<HTMLButtonElement>("doctor-setup"),
  doctorResults: element("doctor-results"),
};

const workspaceTabs = {
  open: {
    control: element<HTMLButtonElement>("workspace-open-tab"),
    panel: element("workspace-open-panel"),
  },
  create: {
    control: element<HTMLButtonElement>("workspace-create-tab"),
    panel: element("workspace-create-panel"),
  },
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
let busyActivity: BusyActivity = "working";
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
let activeWorkspaceTab: WorkspaceTab | null = null;
let dialogBusy = false;
let pickingPath = false;
let wipePointer: number | null = null;

let settingsSaveSeq = 0;
let settingsSaveInFlight = 0;
let settingsSaveTimer: number | null = null;
let settingsPicking = false;
let doctorBusy = false;
let doctorAutoSetup = false;
let doctorResult: DoctorResult | null = null;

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
    throw new Error(content.join("\n") || details?.message || (isZh() ? "工程操作失败。" : "Project operation failed."));
  }
  if (result.structuredContent) return result.structuredContent as T;
  for (const text of content) {
    try {
      return JSON.parse(text) as T;
    } catch {
      // Informational text can accompany the JSON result.
    }
  }
  throw new Error(content[0] || (isZh() ? "工具没有返回工程数据。" : "Tool did not return project data."));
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
          throw new Error(isZh() ? "工具没有返回有效的幻灯片尺寸。" : "Tool did not return valid slide dimensions.");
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
  const count = state.slides.length;
  let status = "synced";
  let label = historical()
    ? (isZh() ? "快照预览" : "Snapshot")
    : isZh() ? `${count} 页 · 已同步` : `${count} ${count === 1 ? "slide" : "slides"} · Synced`;
  if (connectFailed || (!ui.notice.hidden && ui.notice.dataset.error === "true")) {
    status = "error";
    label = isZh() ? "出错了" : "Error";
  } else if (!ready || busy || loading) {
    status = "loading";
    label = !ready
      ? (isZh() ? "连接中" : "Connecting")
      : busy ? busyActivityLabels[activeLang][busyActivity] : (isZh() ? "加载中" : "Loading");
  } else if (stageImageError || beforeImageError || shapeError) {
    status = "error";
    label = isZh() ? "预览错误" : "Preview Error";
  } else if (stale || !state.project || !state.slides.length) {
    status = "stale";
    label = stale
      ? (isZh() ? "预览待同步" : "Stale Preview")
      : state.project ? (isZh() ? "待验片" : "Unverified") : (isZh() ? "未打开" : "No Project");
  } else if (pageLoading) {
    status = "loading";
    label = isZh() ? "加载中" : "Loading";
  }
  ui.statusChip.dataset.status = status;
  if (ui.statusLabel.textContent !== label) ui.statusLabel.textContent = label;
}

function option(value: string, text: string) {
  const entry = node("option", "", text);
  entry.value = value;
  return entry;
}

function snapshotContents(snapshot: Snapshot) {
  if (isZh()) {
    if (snapshot.deckFile) return "含 .pptx";
    if (snapshot.slideCount === 0) return snapshot.gitCommit ? "仅源码" : "无留存内容";
    return snapshot.gitCommit ? "仅源码+预览" : "仅预览";
  }
  if (snapshot.deckFile) return "Includes .pptx";
  if (snapshot.slideCount === 0) return snapshot.gitCommit ? "Source only" : "Empty";
  return snapshot.gitCommit ? "Source + Previews" : "Previews only";
}

function snapshotLabel(snapshot: Snapshot, latest: boolean) {
  const date = new Date(snapshot.createdAt);
  const timestamp = Number.isNaN(date.valueOf()) ? "" : ` · ${dateFormatters[activeLang].format(date)}`;
  const note = snapshot.note ? ` · ${snapshot.note.replace(/\s+/g, " ")}` : "";
  const changed = snapshot.changedSlides.length;
  if (isZh()) {
    return `${snapshot.milestone ? "里程碑 · " : ""}${latest ? "最新快照" : "历史快照"} ${snapshot.id} · ${snapshotContents(snapshot)}${timestamp} · ${changed} 页变动${note}`;
  }
  return `${snapshot.milestone ? "Milestone · " : ""}${latest ? "Latest" : "Snapshot"} ${snapshot.id} · ${snapshotContents(snapshot)}${timestamp} · ${changed} changed${note}`;
}

function renderToolbar() {
  const projectDir = currentPath() ?? "";
  const projects = state.projects.slice();
  if (state.project && !projects.some((project) => project.projectDir === projectDir)) {
    projects.unshift(state.project);
  }
  const placeholder = option(
    "",
    ready ? (isZh() ? "选择工程" : "Select project") : (isZh() ? "正在连接…" : "Connecting…"),
  );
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
  const stageLabel = stage && relayStageLabels[activeLang][stage];
  ui.projectMeta.hidden = !template && !stageLabel;
  ui.projectTemplate.hidden = !template;
  ui.projectTemplate.title = template ?? "";
  ui.projectTemplate.textContent = template
    ? `${isZh() ? "模板" : "Template"} ${template.split(/[\\/]/).pop()}` : "";
  ui.projectStage.hidden = !stageLabel;
  ui.projectStage.textContent = stageLabel ? `${isZh() ? "阶段" : "Stage"} ${stageLabel}` : "";
  ui.versionToolbar.hidden = !projectDir;
  ui.snapshot.hidden = !projectDir;
  const latest = state.snapshots[0];
  const liveText = isZh() ? "实时预览" : "Live Preview";
  ui.snapshot.replaceChildren(option("", latest ? `${liveText} · ${latest.id}` : liveText), ...state.snapshots.map(
    (snapshot, index) => option(snapshot.id, snapshotLabel(snapshot, index === 0)),
  ));
  ui.snapshot.value = state.selectedSnapshotId ?? "";

  const snapshot = state.snapshots.find((item) => item.id === state.selectedSnapshotId);
  ui.snapshot.title = snapshot ? snapshotLabel(snapshot, snapshot === latest)
    : latest ? (isZh() ? `实时预览 · 最新快照 ${latest.id}` : `Live Preview · Latest ${latest.id}`) : liveText;
  ui.milestone.setAttribute("aria-pressed", String(Boolean(snapshot?.milestone)));
  ui.milestone.title = snapshot?.milestone
    ? (isZh() ? "取消里程碑" : "Remove milestone")
    : (isZh() ? "标记里程碑" : "Pin as milestone");
  ui.restore.title = snapshot && !snapshot.deckFile && !snapshot.gitCommit
    ? (isZh() ? "此快照没有可恢复的工程文件" : "This snapshot has no restorable project files")
    : (isZh() ? "将工程恢复到所选快照" : "Restore project to selected snapshot");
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
  ui.approvalLabel.textContent = ui.approval.checked
    ? (isZh() ? "本页已通过" : "Approved")
    : (isZh() ? "本页通过" : "Approve");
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
  ui.send.textContent = isZh() ? `发给 Agent 修改 (${count})` : `Send to Agent (${count})`;
  ui.context.title = isZh()
    ? `将${scope === "all" ? "全部页" : "当前页"}的 ${count} 条待处理批注挂到下条消息`
    : `Attach ${count} open ${count === 1 ? "note" : "notes"} from ${scope === "all" ? "all slides" : "this slide"} to the next message`;
  ui.relayHint.hidden = capabilities.send && capabilities.context;
  ui.relayHint.textContent = globalView || noConversation
    ? (isZh() ? "对话联动仅在对话侧栏中可用。" : "Chat relay is only available in the conversation side pane.")
    : !capabilities.send && !capabilities.context
      ? (isZh() ? "当前宿主未开启对话联动。" : "Chat relay is not enabled by the current host.")
      : !capabilities.send
        ? (isZh() ? "当前宿主未开启发送消息。" : "Sending messages is not enabled by the current host.")
        : (isZh() ? "当前宿主未开启更新消息上下文。" : "Updating model context is not enabled by the current host.");
}

function projectEmpty() {
  ui.emptyTitle.textContent = connectFailed
    ? (isZh() ? "未能连接审片台" : "Unable to Connect")
    : ready ? (isZh() ? "暂无打开的工程" : "No Project Open") : (isZh() ? "正在连接审片台" : "Connecting to Studio");
  ui.emptyDetail.textContent = connectFailed
    ? (isZh() ? "请在 Antigravity 中重新打开 Diapo PPT Studio。" : "Reopen Diapo PPT Studio from Antigravity.")
    : ready
      ? (isZh() ? "打开 .pptstudio.json 工作区文件，或创建工程后开始审片。" : "Open a .pptstudio.json workspace file or create a project to start reviewing.")
      : (isZh() ? "正在读取工程和审片记录。" : "Loading projects and review history.");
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
  ui.afterVersion.textContent = isZh()
    ? `修改后 · ${state.selectedSnapshotId ?? "当前工作版本"}`
    : `After · ${state.selectedSnapshotId ?? "Working copy"}`;
}

function updatePagePosition() {
  ui.pagePosition.textContent = slideNumber
    ? `${String(slideNumber).padStart(2, "0")} / ${String(state.slides.length).padStart(2, "0")}`
    : (isZh() ? "暂无页面" : "No slides");
}

function installState(next: ProjectState, focus?: number) {
  if (next.settings && settingsSaveInFlight === 0) {
    applySettings(next.settings);
  }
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

async function loadSettingsFallback() {
  if (settingsLoaded || !ready || settingsSaveInFlight > 0) return;
  try {
    const result = await callTool<{ settings?: Partial<StudioSettings> }>("ui_get_settings", {});
    if (result?.settings && settingsSaveInFlight === 0) {
      applySettings(result.settings);
    }
  } catch {
    // Settings remain at defaults if older backend lacks ui_get_settings.
  }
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
    if (version === stateVersion) {
      installState(next, focus);
      if (!settingsLoaded && !next.settings) void loadSettingsFallback();
    }
  } catch (error) {
    if (version === stateVersion) {
      notice(
        isZh() ? `读取工程失败。${errorText(error)}` : `Failed to load project. ${errorText(error)}`,
        true,
        () => void refreshState(projectDir, snapshotId, focus),
      );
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

async function mutate(label: string, action: () => Promise<void>, activity: BusyActivity = "working") {
  if (busy || loading || !ready) return;
  busy = true;
  busyActivity = activity;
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
  if (isZh()) {
    return [
      `第 ${slide.slideNumber} 页`,
      slide.approved ? "已通过" : "",
      slide.openAnnotationCount ? `${slide.openAnnotationCount} 条待处理批注` : "",
      slide.changedFromPrev ? "较上一快照有变化" : "",
    ].filter(Boolean).join("，");
  }
  return [
    `Slide ${slide.slideNumber}`,
    slide.approved ? "Approved" : "",
    slide.openAnnotationCount ? `${slide.openAnnotationCount} open ${slide.openAnnotationCount === 1 ? "note" : "notes"}` : "",
    slide.changedFromPrev ? "Changed from previous snapshot" : "",
  ].filter(Boolean).join(", ");
}

const thumbs = new Map<number, { control: HTMLButtonElement; meta: HTMLElement; media: HTMLElement }>();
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
        media.dataset.state = "none";
        media.textContent = isZh() ? "无预览" : "No preview";
        return;
      }
      const image = node("img");
      image.alt = "";
      image.decoding = "async";
      image.addEventListener("error", () => {
        media.dataset.state = "error";
        media.textContent = isZh() ? "预览不可用" : "Unavailable";
      }, { once: true });
      image.src = url;
      delete media.dataset.state;
      media.replaceChildren(image);
    }).catch(() => {
      if (media.isConnected) {
        media.dataset.state = "error";
        media.textContent = isZh() ? "预览不可用" : "Unavailable";
      }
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
      const media = node("span", "thumb-media", isZh() ? "载入中…" : "Loading…");
      media.dataset.state = "loading";
      media.setAttribute("aria-hidden", "true");
      control.append(media, meta);
      control.addEventListener("click", () => navigate(slide.slideNumber));
      thumbRequests.set(media, {
        projectDir,
        snapshotId: state.selectedSnapshotId,
        slideNumber: slide.slideNumber,
        sha: slide.sha256,
      });
      thumbs.set(slide.slideNumber, { control, meta, media });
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
    if (tile.media.dataset.state === "loading") tile.media.textContent = isZh() ? "载入中…" : "Loading…";
    else if (tile.media.dataset.state === "none") tile.media.textContent = isZh() ? "无预览" : "No preview";
    else if (tile.media.dataset.state === "error") tile.media.textContent = isZh() ? "预览不可用" : "Unavailable";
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
  ui.wipe.setAttribute("aria-valuetext", isZh() ? `修改前 ${value}%` : `Before ${value}%`);
  ui.wipeControls.hidden = !showBoth;
  ui.beforeImage.hidden = !showBoth || value === 0;
  ui.splitBar.hidden = !showBoth || (wipePointer === null && (value === 0 || value === 100));
  ui.canvas.dataset.comparison = String(showBoth);
  ui.slideImage.alt = isZh()
    ? `第 ${slideNumber} 页${compare ? "，修改后" : ""}`
    : `Slide ${slideNumber}${compare ? ", after" : ""}`;
  ui.beforeImage.alt = isZh() ? `第 ${slideNumber} 页，修改前` : `Slide ${slideNumber}, before`;
}

function renderStagePlaceholder() {
  const slide = currentSlide();
  const projectDir = currentPath();
  if (!slide || !projectDir) {
    ui.placeholder.textContent = isZh()
      ? "暂无幻灯片预览。完成构建后可用「全量验片」生成预览。"
      : "No slide previews yet. Build your deck and run Verify All to render previews.";
    return;
  }
  if (stageImageError) {
    ui.placeholder.textContent = state.selectedSnapshotId
      ? (isZh() ? "该快照的此页预览不可用。" : "Preview unavailable for this slide in the selected snapshot.")
      : staleLivePreview()
        ? (isZh() ? "本页预览不可用。" : "Preview unavailable for this slide.")
        : (isZh() ? "本页预览不可用。可在工具栏刷新本页。" : "Preview unavailable for this slide. Use Refresh Slide in the toolbar.");
    return;
  }
  ui.placeholder.textContent = isZh() ? "正在载入幻灯片…" : "Loading slide…";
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
  let hint = isZh() ? "正在读取幻灯片预览…" : "Loading slide preview…";
  if (compare) {
    hint = stageImageReady && beforeImageReady
      ? (isZh() ? "拖动滑块查看修改前后。" : "Drag the divider to compare before and after.")
      : beforeImageError
        ? (isZh() ? "对比快照没有此页，或预览不可用。" : "This slide is missing or unavailable in the baseline snapshot.")
        : (isZh() ? "正在读取对比预览…" : "Loading comparison preview…");
  } else if (historical()) {
    hint = isZh()
      ? "快照预览 · 切换至当前工作版本以定位批注或审批。"
      : "Snapshot preview · Switch to Live Preview to annotate or approve.";
  } else if (stageImageReady) {
    hint = shapeError
      ? (isZh() ? "形状与尺寸暂不可用。" : "Shape map and dimensions are unavailable.")
      : !shapes
        ? (isZh() ? "正在读取幻灯片尺寸与形状…" : "Loading slide geometry and shapes…")
        : isZh()
          ? ({
            browse: "点击形状可批注。带 !! 徽章的形状是 Morph 锚点。",
            pin: "点击画布落下图钉。",
            box: "在画布上拖动以框选区域。",
          })[mode]
          : ({
            browse: "Click a shape to annotate. Shapes badged !! are Morph anchors.",
            pin: "Click the slide to drop a pin.",
            box: "Drag on the slide to box a region.",
          })[mode];
  }
  ui.stageHint.textContent = hint;
}

async function loadStageImage(request: ImageRequest, image: HTMLImageElement, version: number) {
  const needed = () => version === stageVersion;
  const url = await fetchImage(request, "stage", needed);
  if (!needed()) return false;
  if (!url) throw new Error(isZh() ? "没有预览图片。" : "No preview image available.");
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
  renderStagePlaceholder();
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
      renderStagePlaceholder();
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
      const label = `${shapeName(shape)}${anchor ? (isZh() ? " · Morph 锚点" : " · Morph anchor") : ""}`;
      hotspot.dataset.shapeIndex = String(shape.index);
      hotspot.title = label;
      hotspot.setAttribute("aria-label", isZh() ? `批注形状 ${label}` : `Annotate shape ${label}`);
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
    marker.setAttribute(
      "aria-label",
      isZh() ? `批注 ${numbers.get(annotation.id)}，${annotation.comment}` : `Note ${numbers.get(annotation.id)}: ${annotation.comment}`,
    );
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

function dimensions(annotation: AnnotationInput) {
  const rect = geometry(annotation);
  if (isZh()) {
    const values = `x ${rect.xIn.toFixed(4)}，y ${rect.yIn.toFixed(4)}`;
    if (annotation.kind === "pin") return `${values} 英寸`;
    return `${values}，宽 ${rect.wIn.toFixed(4)}，高 ${rect.hIn.toFixed(4)} 英寸`;
  }
  const values = `x ${rect.xIn.toFixed(4)}, y ${rect.yIn.toFixed(4)}`;
  if (annotation.kind === "pin") return `${values} in`;
  return `${values}, w ${rect.wIn.toFixed(4)}, h ${rect.hIn.toFixed(4)} in`;
}

function persistedShape(annotation: AnnotationInput): ShapeRef | null {
  if (annotation.shapeIndex == null) return null;
  return { index: annotation.shapeIndex, name: annotation.shapeName ?? "" };
}

function locationText(annotation: AnnotationInput) {
  const shape = persistedShape(annotation);
  return `${dimensions(annotation)}${shape ? ` · ${shapeName(shape)}` : ""}`;
}

function renderDraftHeader() {
  if (!draft) return;
  const { annotation, hits } = draft;
  const kindLabel = annotationKinds[activeLang][annotation.kind];
  ui.editorTitle.textContent = annotation.id
    ? (isZh() ? "编辑批注" : "Edit Note")
    : (isZh() ? `添加${kindLabel}批注` : `Add ${kindLabel} Note`);
  ui.editorLocation.textContent = isZh()
    ? `第 ${annotation.slideNumber} 页 · ${locationText(annotation)}`
    : `Slide ${annotation.slideNumber} · ${locationText(annotation)}`;
  ui.editorHits.hidden = annotation.kind !== "box";
  ui.editorHits.replaceChildren(...(hits.length
    ? hits.map((shape) => node("li", "", shapeName(shape)))
    : [node("li", "", isZh() ? "区域内没有命中形状。" : "No shapes matched inside selection.")]));
}

function openDraft(next: Draft) {
  if (loading || busy || staleLivePreview()) return;
  cancelDrag();
  editorReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  draft = next;
  renderDraftHeader();
  ui.comment.value = next.annotation.comment;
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
  const openCount = relayItems().length;
  ui.openCount.textContent = isZh() ? `${openCount} 待处理` : `${openCount} Open`;
  for (const control of ui.scopes) control.setAttribute("aria-pressed", String(control.dataset.scope === scope));
  ui.filter.value = filter;
  const annotations = state.annotations.filter((annotation) =>
    (scope === "all" || annotation.slideNumber === slideNumber) &&
    (filter === "all" || annotation.status === filter),
  ).sort((a, b) => a.slideNumber - b.slideNumber);
  if (!annotations.length) {
    const text = filter === "open"
      ? (isZh() ? "没有待处理的批注。" : "No open notes.")
      : filter === "resolved"
        ? (isZh() ? "没有已解决的批注。" : "No resolved notes.")
        : (isZh() ? "还没有批注。" : "No notes yet.");
    ui.list.replaceChildren(node("p", "queue-empty", text));
    renderControls();
    return;
  }
  const numbers = annotationNumbers();
  const rows = annotations.map((annotation) => {
    const row = node("article", "annotation-row");
    const jump = button("", "annotation-jump");
    const resolved = annotation.status === "resolved";
    const status = node(
      "span",
      "badge badge-warn annotation-status",
      resolved ? (isZh() ? "已解决" : "Resolved") : (isZh() ? "待处理" : "Open"),
    );
    status.dataset.resolved = String(resolved);
    const page = String(annotation.slideNumber).padStart(2, "0");
    const shape = persistedShape(annotation);
    const location = `${annotation.xIn.toFixed(2)}, ${annotation.yIn.toFixed(2)}in`;
    const target = shape?.name || annotationKinds[activeLang][annotation.kind];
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
    const edit = button(isZh() ? "编辑" : "Edit", "annotation-edit");
    edit.addEventListener("click", () => editAnnotation(annotation));
    const toggle = button(
      resolved ? (isZh() ? "重新打开" : "Reopen") : (isZh() ? "标为已解决" : "Resolve"),
    );
    toggle.addEventListener("click", () => {
      report(saveAnnotation({ ...annotation, status: resolved ? "open" : "resolved" }));
    });
    const remove = button(isZh() ? "删除" : "Delete");
    remove.addEventListener("click", () => confirmDelete(annotation));
    actions.append(edit, toggle, remove);
    row.append(jump, node("p", "annotation-comment", annotation.comment));
    if (resolved && annotation.resolutionNote) {
      row.append(node(
        "p",
        "annotation-location",
        `${isZh() ? "解决说明" : "Resolution"} · ${annotation.resolutionNote}`,
      ));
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
  return mutate(isZh() ? "正在保存批注…" : "Saving note…", async () => {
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
    notice(annotation.status === "resolved"
      ? (isZh() ? "批注已标为解决。" : "Note marked as resolved.")
      : (isZh() ? "批注已保存。" : "Note saved."));
  });
}

function setDialogPathStatus(message: string) {
  ui.dialogPathStatus.textContent = message;
  ui.dialogPathStatus.hidden = !message;
}

async function pickWorkspacePath(control: HTMLButtonElement) {
  const input = control.parentElement?.querySelector("input");
  if (!input || dialogBusy || pickingPath) return;
  const pickerMode = control.dataset.picker as PickerMode;
  const initialDir = pickerMode === "template"
    ? (ui.projectDirInput.value.trim() || settings.defaultProjectsDir || state.activeProjectDir)
    : pickerMode === "folder"
      ? (ui.projectDirInput.value.trim() || settings.defaultProjectsDir || state.activeProjectDir)
      : (settings.defaultProjectsDir || state.activeProjectDir);
  const original = input.value;
  const action = dialogAction;
  const isCurrent = () => ui.dialog.open && dialogAction === action;
  pickingPath = true;
  control.setAttribute("aria-busy", "true");
  setDialogPathStatus(isZh() ? "正在等待选择…" : "Waiting for selection…");
  renderDialogControls();
  try {
    const result = await callTool<{ canceled: boolean; path: string | null; unsupported?: boolean }>("ui_pick_path", {
      mode: pickerMode,
      ...(initialDir ? { initial_dir: initialDir } : {}),
      title: pickerTitlesByLang[activeLang][pickerMode],
    }, 300_000);
    if (!isCurrent()) return;
    setDialogPathStatus(result.unsupported
      ? (isZh() ? "当前环境无法打开 Windows 选择窗口，可以直接输入路径。" : "Native picker is unavailable in this environment; enter the path directly.")
      : "");
    if (!result.unsupported && !result.canceled && result.path && input.value === original) {
      input.value = result.path;
      input.focus();
    }
  } catch (error) {
    if (isCurrent()) {
      setDialogPathStatus(isZh()
        ? `无法打开选择窗口，可以直接输入路径。 ${errorText(error)}`
        : `Could not open picker; enter the path directly. ${errorText(error)}`);
    }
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
  activeWorkspaceTab = null;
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
    if (!/\.pptstudio\.json$/i.test(workspaceFile)) {
      throw new Error(isZh()
        ? "请选择或输入 .pptstudio.json 工作区文件的路径。"
        : "Please select or enter a .pptstudio.json workspace file path.");
    }
    return mutate(isZh() ? "正在打开工程…" : "Opening project…", async () => {
      const next = await callTool<ProjectState>("ui_open_workspace", { workspace_file: workspaceFile });
      installState(next);
      notice(isZh() ? "工程已打开。" : "Project opened.");
    });
  }
  const title = value("title");
  const projectDir = value("project_dir");
  const templatePath = value("template_path");
  if (!title) throw new Error(isZh() ? "请输入工程标题。" : "Please enter a project title.");
  if (!projectDir) throw new Error(isZh() ? "请输入新建工程的存放目录。" : "Please enter a folder for the new project.");
  return mutate(isZh() ? "正在新建工程…" : "Creating project…", async () => {
    const next = await callTool<ProjectState>("ui_create_project", {
      project_dir: projectDir, title, ...(templatePath ? { template_path: templatePath } : {}), aspect: value("aspect"),
    }, 180_000);
    installState(next);
    notice(isZh() ? "工程已创建。" : "Project created.");
  });
}

function selectWorkspaceTab(tab: WorkspaceTab) {
  activeWorkspaceTab = tab;
  const active = workspaceTabs[tab];
  for (const { control, panel } of Object.values(workspaceTabs)) {
    const selected = control === active.control;
    control.setAttribute("aria-selected", String(selected));
    control.tabIndex = selected ? 0 : -1;
    panel.hidden = !selected;
  }
  dialogAction = (data) => submitWorkspace(tab, data);
  ui.dialogSubmit.textContent = tab === "open"
    ? (isZh() ? "打开工程" : "Open Project")
    : (isZh() ? "创建工程" : "Create Project");
  ui.dialogError.hidden = true;
  setDialogPathStatus("");
  renderDialogControls();
}

function openWorkspaceDialog(tab: WorkspaceTab) {
  if (loading || busy || dialogBusy || ui.dialog.open) return;
  prepareDialog(isZh() ? "打开或新建工程" : "Open or Create Project");
  ui.dialogForm.reset();
  const aspectRadio = ui.dialogForm.querySelector<HTMLInputElement>(
    `input[name="aspect"][value="${settings.defaultAspect}"]`,
  );
  if (aspectRadio) aspectRadio.checked = true;
  ui.dialogTitle.hidden = true;
  ui.workspaceTabs.hidden = ui.workspaceFields.hidden = false;
  selectWorkspaceTab(tab);
  ui.dialog.showModal();
  workspaceTabs[tab].panel.querySelector("input")?.focus();
}

function confirmDelete(annotation: Annotation) {
  const projectDir = currentPath();
  if (!projectDir) return;
  openDialog(
    isZh() ? "删除批注" : "Delete Note",
    isZh() ? "删除" : "Delete",
    [],
    () => mutate(isZh() ? "正在删除批注…" : "Deleting note…", async () => {
      const result = await callTool<{ deleted: boolean; annotations: Annotation[] }>("ui_delete_annotation", {
        project_dir: projectDir, annotation_id: annotation.id,
      });
      if (draft?.annotation.id === annotation.id) closeDraft(false);
      if (selectedId === annotation.id) selectedId = "";
      installAnnotations(result.annotations);
      notice(result.deleted
        ? (isZh() ? "批注已删除。" : "Note deleted.")
        : (isZh() ? "该批注已被移除。" : "Note was already removed."));
    }),
    isZh() ? `删除第 ${annotation.slideNumber} 页的这条批注？` : `Delete this note on Slide ${annotation.slideNumber}?`,
  );
}

function openCapture() {
  const projectDir = currentPath();
  if (!projectDir || historical() || staleLivePreview()) return;
  openDialog(
    isZh() ? "拍快照" : "Take Snapshot",
    isZh() ? "拍快照" : "Take Snapshot",
    [{ name: "note", label: isZh() ? "版本备注（可选）" : "Version note (optional)" }],
    (data) => {
      if (staleLivePreview()) {
        throw new Error(isZh() ? "请先全量验片，再拍快照。" : "Run Verify All before taking a snapshot.");
      }
      const note = String(data.get("note") ?? "").trim();
      return mutate(isZh() ? "正在保存快照…" : "Saving snapshot…", async () => {
        const { snapshot } = await callTool<{ snapshot: Snapshot }>("ui_create_snapshot", {
          project_dir: projectDir, ...(note ? { note } : {}),
        }, 180_000);
        const changed = snapshot.changedSlides.length;
        notice(isZh()
          ? `已保存快照 ${snapshot.id}。${changed} 页有变动。`
          : `Saved snapshot ${snapshot.id}. ${changed} ${changed === 1 ? "slide" : "slides"} changed.`);
        await refreshState(projectDir, snapshot.id, slideNumber);
      });
    },
  );
}

function toggleMilestone() {
  const projectDir = currentPath();
  const snapshot = state.snapshots.find((item) => item.id === state.selectedSnapshotId);
  if (!projectDir || !snapshot) return;
  report(mutate(isZh() ? "正在更新里程碑…" : "Updating milestone…", async () => {
    const result = await callTool<{ snapshot: Snapshot; snapshots: Snapshot[] }>("ui_toggle_milestone", {
      project_dir: projectDir, snapshot_id: snapshot.id, milestone: !snapshot.milestone,
    });
    state.snapshots = result.snapshots;
    renderToolbar();
    populateCompare();
    const updated = result.snapshot;
    if (isZh()) {
      const status = updated.milestone ? "已标记里程碑。" : "已取消里程碑。";
      const remaining = updated.deckFile
        ? updated.gitCommit ? "可恢复 .pptx 与源码。" : "可恢复 .pptx。"
        : updated.gitCommit ? "可恢复源码。" : "此快照没有可恢复的工程文件。";
      notice(`${status}${remaining}${updated.deckFile ? "" : "此快照已无可恢复的 .pptx。"}`);
    } else {
      const status = updated.milestone ? "Pinned as milestone." : "Milestone removed.";
      const remaining = updated.deckFile
        ? updated.gitCommit ? "Restorable: .pptx and source." : "Restorable: .pptx."
        : updated.gitCommit ? "Restorable: source only (.pptx unavailable)." : "No restorable project files in this snapshot.";
      notice(`${status} ${remaining}`);
    }
  }));
}

function confirmRestore() {
  const projectDir = currentPath();
  const snapshot = state.snapshots.find((item) => item.id === state.selectedSnapshotId);
  if (!projectDir || !snapshot) return;
  const available = [
    snapshot.deckFile ? ".pptx" : "",
    snapshot.gitCommit ? (isZh() ? "源码" : "source files") : "",
  ].filter(Boolean).join(isZh() ? "与" : " and ");
  if (!available) return;
  const restore = (forceTarget = false): Promise<void> => mutate(isZh() ? "正在恢复快照…" : "Restoring snapshot…", async () => {
    let result: RestoreResult;
    try {
      result = await callTool<RestoreResult>("ui_restore_snapshot", {
        project_dir: projectDir, snapshot_id: snapshot.id, ...(forceTarget ? { force_target: true } : {}),
      }, 180_000);
    } catch (error) {
      const message = errorText(error);
      if (forceTarget || !message.includes("DECK_TARGET_MISMATCH")) throw error;
      ui.dialogTitle.textContent = snapshot.deckFile
        ? (isZh() ? "确认恢复到当前绑定的 .pptx" : "Confirm Restore to Active .pptx")
        : (isZh() ? "确认继续恢复源码" : "Confirm Source Restore");
      ui.dialogSubmit.textContent = snapshot.deckFile
        ? (isZh() ? "覆盖并恢复" : "Overwrite & Restore")
        : (isZh() ? "恢复源码" : "Restore Source");
      const effect = snapshot.deckFile
        ? (isZh() ? "继续将覆盖当前绑定的 .pptx。" : "Continuing will overwrite the currently bound .pptx.")
        : (isZh() ? "继续将恢复快照中的源码。" : "Continuing will restore the source files from this snapshot.");
      setDialogDescription(isZh()
        ? `快照 ${snapshot.id} 记录的 .pptx 路径与工程当前绑定的路径不同。${effect}\n\n${message}`
        : `Snapshot ${snapshot.id} points to a different .pptx path than the active project. ${effect}\n\n${message}`);
      dialogAction = () => restore(true);
      notice("");
      return;
    }
    compare = false;
    if (state.project) state.project.previewStale = result.previewStale ?? true;
    let message = isZh() ? "此次恢复未写入 .pptx 或源码。" : "Restore did not overwrite .pptx or source files.";
    if (result.restoredDeck && result.restoredSources) {
      message = isZh() ? "已恢复 .pptx 与源码。" : "Restored .pptx and source files.";
    } else if (result.restoredDeck) {
      message = snapshot.gitCommit
        ? (isZh() ? "已恢复 .pptx，源码未恢复。" : "Restored .pptx; source files were not restored.")
        : (isZh() ? "已恢复 .pptx。" : "Restored .pptx.");
    } else if (result.restoredSources) {
      message = snapshot.deckFile
        ? (isZh() ? "已恢复源码，.pptx 未恢复。" : "Restored source files; .pptx was not restored.")
        : (isZh() ? "已恢复源码，快照未保留 .pptx。请重新构建后进行全量验片。" : "Restored source files (snapshot did not store .pptx). Rebuild and run Verify All.");
    }
    notice(message);
    await refreshState(projectDir, undefined, slideNumber);
  });
  openDialog(
    isZh() ? "恢复快照" : "Restore Snapshot",
    isZh() ? "恢复工程" : "Restore Project",
    [],
    () => restore(),
    isZh()
      ? `恢复 ${snapshot.id} 将覆盖当前工程中的${available}。`
      : `Restoring ${snapshot.id} will overwrite ${available} in the current project.`,
  );
}

function verify(page?: number) {
  const projectDir = currentPath();
  if (!projectDir || historical() || (page && staleLivePreview())) return;
  report(mutate(
    page
      ? (isZh() ? `正在刷新第 ${page} 页…` : `Refreshing Slide ${page}…`)
      : (isZh() ? "正在全量验片…" : "Verifying all slides…"),
    async () => {
      const result = await callTool<{ ok: boolean; visualVerified: boolean; previewPublished: boolean; stdout?: string }>("ui_verify_slides", {
        project_dir: projectDir, ...(page ? { slides: [page] } : {}),
      }, 300_000);
      if (!result.ok) {
        const details = result.stdout?.trim().slice(-700);
        throw new Error(`${isZh() ? "验片失败。" : "Verification failed."}${details ? `\n${details}` : ""}`);
      }
      if (result.visualVerified === false) {
        notice(isZh() ? "仅完成 OPC 校验（未导出视觉预览）" : "OPC check passed (visual previews not exported).");
      } else if (result.visualVerified === true && result.previewPublished === true) {
        notice(page
          ? (isZh() ? `第 ${page} 页已刷新。` : `Slide ${page} refreshed.`)
          : (isZh() ? "全量验片已完成，预览已更新。" : "Full verification complete; previews updated."));
      } else {
        notice(isZh() ? "验片已完成，预览未确认更新。" : "Verification complete; preview update unconfirmed.");
      }
      await refreshState(projectDir, undefined, page ?? slideNumber);
    },
    page ? "refreshing" : "verifying",
  ));
}

function setApproval(approved: boolean) {
  const projectDir = currentPath();
  const slide = currentSlide();
  if (!projectDir || !slide) return;
  report(mutate(isZh() ? "正在保存审批…" : "Saving approval…", async () => {
    const { approvedSlides } = await callTool<{ approvedSlides: number[] }>("ui_set_slide_approval", {
      project_dir: projectDir, slide_number: slide.slideNumber, approved,
    });
    if (state.project) state.project.approvedSlides = approvedSlides;
    const approvedSet = new Set(approvedSlides);
    for (const item of state.slides) item.approved = approvedSet.has(item.slideNumber);
    updateFilmstrip();
    notice(approved
      ? (isZh() ? `第 ${slide.slideNumber} 页已标记通过。` : `Slide ${slide.slideNumber} marked as approved.`)
      : (isZh() ? `已取消第 ${slide.slideNumber} 页审批。` : `Approval removed for Slide ${slide.slideNumber}.`));
  }));
}

function inlineCode(text: string) {
  const singleLine = text.replace(/[\r\n]+/g, " ");
  const fences = singleLine.match(/`+/g) ?? [];
  const fence = "`".repeat(Math.max(0, ...fences.map((value) => value.length)) + 1);
  return `${fence} ${singleLine} ${fence}`;
}

function buildRelayMessage(projectDir: string, items: Annotation[]) {
  const pages = new Map<number, Annotation[]>();
  for (const item of items) {
    const annotations = pages.get(item.slideNumber) ?? [];
    annotations.push(item);
    pages.set(item.slideNumber, annotations);
  }
  const lines = isZh()
    ? [
      "# Diapo PPT Studio 审片修改",
      "",
      `- 工程路径 ${inlineCode(projectDir)}`,
      "",
      "请在该工程中按页处理以下待办，重新构建并验片，完成后更新对应批注状态。",
    ]
    : [
      "# Diapo PPT Studio Review Revisions",
      "",
      `- Project path ${inlineCode(projectDir)}`,
      "",
      "Please address the following open review notes slide by slide in this project, rebuild and verify the deck, then update each annotation status once resolved.",
    ];
  for (const [page, annotations] of [...pages].sort(([a], [b]) => a - b)) {
    lines.push("", isZh() ? `## 第 ${page} 页` : `## Slide ${page}`);
    for (const item of annotations) {
      const shape = persistedShape(item);
      const kindLabel = annotationKinds[activeLang][item.kind];
      lines.push("", isZh() ? `- 批注 ${inlineCode(item.id)} · ${kindLabel}` : `- Note ${inlineCode(item.id)} · ${kindLabel}`);
      if (shape) {
        lines.push(isZh() ? `  - 命中形状 ${inlineCode(shapeName(shape))}` : `  - Matched shape ${inlineCode(shapeName(shape))}`);
      } else {
        lines.push(isZh() ? "  - 命中形状 无" : "  - Matched shape None");
      }
      const rect = geometry(item);
      const location = `xIn=${rect.xIn.toFixed(4)}, yIn=${rect.yIn.toFixed(4)}`;
      const size = item.kind === "pin" ? "" : `, wIn=${rect.wIn.toFixed(4)}, hIn=${rect.hIn.toFixed(4)}`;
      lines.push(isZh() ? `  - 位置（英寸） ${inlineCode(location + size)}` : `  - Position (in) ${inlineCode(location + size)}`);
      lines.push(isZh() ? "  - 修改意见" : "  - Feedback");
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
    const content = [{ type: "text" as const, text: buildRelayMessage(projectDir, items) }];
    if (kind === "send") {
      const result = await app.sendMessage({ role: "user", content });
      if (result.isError) {
        throw new Error(isZh() ? "宿主未接受发送请求，请重试。" : "Host rejected the message; please retry.");
      }
      notice(isZh()
        ? `已向对话发送 ${items.length} 条待处理批注。`
        : `Sent ${items.length} open ${items.length === 1 ? "note" : "notes"} to chat.`);
    } else {
      await app.updateModelContext({ content });
      notice(isZh()
        ? `已将 ${items.length} 条待处理批注挂到下条消息。`
        : `Attached ${items.length} open ${items.length === 1 ? "note" : "notes"} to the next message.`);
    }
  } finally {
    relaying = false;
    renderControls();
  }
}

const systemTheme = matchMedia("(prefers-color-scheme: dark)");
const hostVariables = new Set<string>();

function applyTheme() {
  const root = document.documentElement;
  if (settings.theme === "light" || settings.theme === "dark") {
    applyDocumentTheme(settings.theme);
    return;
  }
  if (hostTheme === "light" || hostTheme === "dark") {
    applyDocumentTheme(hostTheme);
  } else {
    delete root.dataset.theme;
    root.style.removeProperty("color-scheme");
  }
}

function applyStaticI18n() {
  document.documentElement.lang = activeLang;
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    const key = el.dataset.i18n;
    if (key) el.textContent = t(key);
  }
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n-aria-label]")) {
    const key = el.dataset.i18nAriaLabel;
    if (key) el.setAttribute("aria-label", t(key));
  }
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n-title]")) {
    const key = el.dataset.i18nTitle;
    if (key) el.title = t(key);
  }
  for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-i18n-placeholder]")) {
    const key = el.dataset.i18nPlaceholder;
    if (key) el.placeholder = t(key);
  }
}

function refreshLocalizedViews() {
  applyStaticI18n();
  projectEmpty();
  renderToolbar();
  populateCompare();
  updatePagePosition();
  renderQueue();
  updateFilmstrip();
  renderWipe();
  renderStagePlaceholder();
  renderStageHint();
  renderOverlay();
  renderDraftHeader();
  if (ui.dialog.open && activeWorkspaceTab) {
    ui.dialogTitle.textContent = isZh() ? "打开或新建工程" : "Open or Create Project";
    ui.dialogSubmit.textContent = activeWorkspaceTab === "open"
      ? (isZh() ? "打开工程" : "Open Project")
      : (isZh() ? "创建工程" : "Create Project");
  }
  renderControls();
  renderSettingsDialog();
  renderDoctorResults();
}

function applyLanguage(force = false) {
  const nextLang = resolveLanguage(settings.language, hostLocale);
  const changed = nextLang !== activeLang;
  activeLang = nextLang;
  if (changed || force) {
    refreshLocalizedViews();
  }
}

function applySettings(raw: Partial<StudioSettings>) {
  settings = normalizeSettings({ ...settings, ...raw });
  settingsLoaded = true;
  applyTheme();
  applyLanguage();
  renderSettingsDialog();
}

function setSettingsSaveBadge(stateName: "hidden" | "saving" | "saved" | "preview") {
  if (settingsSaveTimer !== null) {
    window.clearTimeout(settingsSaveTimer);
    settingsSaveTimer = null;
  }
  if (stateName === "hidden") {
    ui.settingsSaveStatus.hidden = true;
    delete ui.settingsSaveStatus.dataset.state;
    return;
  }
  ui.settingsSaveStatus.hidden = false;
  ui.settingsSaveStatus.dataset.state = stateName;
  ui.settingsSaveStatus.textContent = stateName === "saving"
    ? (isZh() ? "保存中…" : "Saving…")
    : stateName === "saved"
      ? (isZh() ? "已保存" : "Saved")
      : (isZh() ? "本地预览" : "Preview");
  if (stateName === "saved") {
    settingsSaveTimer = window.setTimeout(() => {
      ui.settingsSaveStatus.hidden = true;
      delete ui.settingsSaveStatus.dataset.state;
      settingsSaveTimer = null;
    }, 2400);
  }
}

function setSettingsError(message = "") {
  ui.settingsError.textContent = message;
  ui.settingsError.hidden = !message;
}

function setSettingsDirStatus(message = "") {
  ui.settingsDirStatus.textContent = message;
  ui.settingsDirStatus.hidden = !message;
}

function renderSettingsDialog() {
  for (const btn of ui.settingsThemeButtons) {
    btn.setAttribute("aria-pressed", String(btn.dataset.settingTheme === settings.theme));
  }
  for (const btn of ui.settingsLanguageButtons) {
    btn.setAttribute("aria-pressed", String(btn.dataset.settingLanguage === settings.language));
  }
  for (const btn of ui.settingsAspectButtons) {
    btn.setAttribute("aria-pressed", String(btn.dataset.settingAspect === settings.defaultAspect));
  }
  for (const btn of ui.settingsRetentionButtons) {
    btn.setAttribute("aria-pressed", String(Number(btn.dataset.settingRetention) === settings.retentionCount));
  }
  for (const btn of ui.settingsWidthButtons) {
    btn.setAttribute("aria-pressed", String(Number(btn.dataset.settingVerifyWidth) === settings.verifyWidth));
  }
  if (document.activeElement !== ui.settingsProjectsDir) {
    ui.settingsProjectsDir.value = settings.defaultProjectsDir;
  }
  ui.settingsClearDir.hidden = !ui.settingsProjectsDir.value.trim();
  ui.settingsBrowseDir.disabled = settingsPicking;
  ui.settingsClearDir.disabled = settingsPicking;
  ui.settingsClose.disabled = settingsPicking;
  ui.settingsDone.disabled = settingsPicking;
  if (!ui.settingsSaveStatus.hidden && ui.settingsSaveStatus.dataset.state) {
    const stateName = ui.settingsSaveStatus.dataset.state as "saving" | "saved" | "preview";
    ui.settingsSaveStatus.textContent = stateName === "saving"
      ? (isZh() ? "保存中…" : "Saving…")
      : stateName === "saved"
        ? (isZh() ? "已保存" : "Saved")
        : (isZh() ? "本地预览" : "Preview");
  }
}

function renderDoctorResults() {
  ui.doctorRun.disabled = doctorBusy;
  ui.doctorSetup.disabled = doctorBusy;
  ui.doctorRun.textContent = doctorBusy && !doctorAutoSetup
    ? (isZh() ? "检查中…" : "Checking…")
    : t("settings.doctorRun");
  ui.doctorSetup.textContent = doctorBusy && doctorAutoSetup
    ? (isZh() ? "初始化中…" : "Setting up…")
    : t("settings.doctorSetup");

  const pythonFailed = Boolean(doctorResult?.checks.some((check) => check.name === "python_venv" && !check.ok));
  ui.doctorSetup.hidden = !pythonFailed;

  if (doctorBusy) {
    const message = doctorAutoSetup
      ? (isZh() ? "正在通过 uv 初始化 Python 运行环境，请稍候…" : "Initializing Python environment via uv…")
      : (isZh() ? "正在检测本地运行环境…" : "Checking local runtime environment…");
    ui.doctorResults.replaceChildren(node("p", "doctor-empty", message));
    return;
  }
  if (!doctorResult) {
    ui.doctorResults.replaceChildren(node(
      "p",
      "doctor-empty",
      isZh()
        ? "点击“检查环境”以检测 Python、浏览器、PowerPoint 与 Git。"
        : "Click \"Run Check\" to inspect Python, browser, PowerPoint, and Git.",
    ));
    return;
  }

  const fragment = document.createDocumentFragment();
  const failedCount = doctorResult.checks.filter((check) => !check.ok).length;
  const summary = node(
    "p",
    "doctor-summary",
    doctorResult.ok
      ? (isZh() ? "全部检查已通过" : "All checks passed")
      : isZh() ? `发现 ${failedCount} 项环境问题` : `${failedCount} ${failedCount === 1 ? "check needs" : "checks need"} attention`,
  );
  summary.dataset.ok = String(doctorResult.ok);
  fragment.append(summary);

  for (const check of doctorResult.checks) {
    const row = node("div", "doctor-row");
    const head = node("div", "doctor-row-head");
    const nameText = doctorCheckLabels[activeLang][check.name] ?? check.name;
    const pill = node("span", "badge doctor-pill", check.ok ? (isZh() ? "正常" : "OK") : (isZh() ? "异常" : "Issue"));
    pill.dataset.ok = String(check.ok);
    head.append(node("span", "doctor-name", nameText), pill);
    row.append(head);
    if (check.detail) {
      const detail = node("p", "doctor-detail", check.detail);
      detail.title = check.detail;
      row.append(detail);
    }
    fragment.append(row);
  }
  ui.doctorResults.replaceChildren(fragment);
}

async function persistSettings(patch: SettingsPatch) {
  settings = normalizeSettings({ ...settings, ...patch });
  applyTheme();
  applyLanguage();
  renderSettingsDialog();
  setSettingsError("");

  if (!ready) {
    setSettingsSaveBadge("preview");
    return;
  }

  const seq = ++settingsSaveSeq;
  settingsSaveInFlight++;
  setSettingsSaveBadge("saving");
  try {
    const payload: Record<string, unknown> = { ...patch };
    const projectDir = currentPath();
    if (projectDir) payload.project_dir = projectDir;
    const result = await callTool<{ settings: StudioSettings }>("ui_save_settings", payload);
    if (seq === settingsSaveSeq) {
      if (result?.settings) {
        settings = normalizeSettings(result.settings);
        settingsLoaded = true;
        applyTheme();
        applyLanguage();
        renderSettingsDialog();
      }
      setSettingsSaveBadge("saved");
    }
  } catch (error) {
    if (seq === settingsSaveSeq) {
      setSettingsSaveBadge("hidden");
      setSettingsError(isZh()
        ? `保存设置失败。${errorText(error)}`
        : `Failed to save settings. ${errorText(error)}`);
    }
  } finally {
    settingsSaveInFlight = Math.max(0, settingsSaveInFlight - 1);
  }
}

async function pickDefaultProjectsDir() {
  if (settingsPicking) return;
  if (!ready) {
    setSettingsDirStatus(isZh()
      ? "请先连接宿主后再使用系统文件夹选择器，或直接输入路径。"
      : "Connect to the host to use the native folder picker, or enter a path directly.");
    return;
  }
  const initialDir = ui.settingsProjectsDir.value.trim() || settings.defaultProjectsDir || state.activeProjectDir;
  settingsPicking = true;
  ui.settingsBrowseDir.setAttribute("aria-busy", "true");
  setSettingsDirStatus(isZh() ? "正在等待选择…" : "Waiting for selection…");
  renderSettingsDialog();
  try {
    const result = await callTool<{ canceled: boolean; path: string | null; unsupported?: boolean }>("ui_pick_path", {
      mode: "folder",
      ...(initialDir ? { initial_dir: initialDir } : {}),
      title: pickerTitlesByLang[activeLang].settingsFolder,
    }, 300_000);
    if (!ui.settingsDialog.open) return;
    setSettingsDirStatus(result.unsupported
      ? (isZh() ? "当前环境无法打开 Windows 选择窗口，可以直接输入路径。" : "Native picker is unavailable in this environment; enter the path directly.")
      : "");
    if (!result.unsupported && !result.canceled && result.path) {
      const nextDir = result.path.trim();
      ui.settingsProjectsDir.value = nextDir;
      ui.settingsClearDir.hidden = !nextDir;
      await persistSettings({ defaultProjectsDir: nextDir });
    }
  } catch (error) {
    if (ui.settingsDialog.open) {
      setSettingsDirStatus(isZh()
        ? `无法打开选择窗口，可以直接输入路径。 ${errorText(error)}`
        : `Could not open picker; enter the path directly. ${errorText(error)}`);
    }
  } finally {
    settingsPicking = false;
    ui.settingsBrowseDir.removeAttribute("aria-busy");
    renderSettingsDialog();
  }
}

function commitDefaultProjectsDir() {
  const nextDir = ui.settingsProjectsDir.value.trim();
  ui.settingsProjectsDir.value = nextDir;
  ui.settingsClearDir.hidden = !nextDir;
  if (nextDir !== settings.defaultProjectsDir) {
    void persistSettings({ defaultProjectsDir: nextDir });
  }
}

async function runDoctorCheck(autoSetup = false) {
  if (doctorBusy) return;
  setSettingsError("");
  if (!ready) {
    setSettingsError(isZh()
      ? "请先连接宿主后再运行环境自检。"
      : "Connect to the host before running environment checks.");
    return;
  }
  doctorBusy = true;
  doctorAutoSetup = autoSetup;
  renderDoctorResults();
  try {
    const result = await callTool<DoctorResult>(
      "ui_run_doctor",
      autoSetup ? { auto_setup: true } : {},
      300_000,
    );
    doctorResult = result;
  } catch (error) {
    setSettingsError(isZh()
      ? `环境自检失败。${errorText(error)}`
      : `Environment check failed. ${errorText(error)}`);
  } finally {
    doctorBusy = false;
    doctorAutoSetup = false;
    renderDoctorResults();
  }
}

function openSettingsDialog() {
  if (ui.dialog.open || ui.settingsDialog.open) return;
  setSettingsError("");
  setSettingsDirStatus("");
  ui.settingsProjectsDir.value = settings.defaultProjectsDir;
  renderSettingsDialog();
  renderDoctorResults();
  ui.settingsDialog.showModal();
  if (ready && !settingsLoaded) void loadSettingsFallback();
}

function closeSettingsDialog() {
  if (settingsPicking) return;
  commitDefaultProjectsDir();
  ui.settingsDialog.close();
}

function applyContext(context?: HostContext, changes = context) {
  if (!context || !changes) return;
  const root = document.documentElement;
  if ("locale" in changes || typeof context.locale === "string") {
    const nextLocale = typeof context.locale === "string" && context.locale.trim()
      ? context.locale.trim()
      : undefined;
    if (nextLocale !== hostLocale) {
      hostLocale = nextLocale;
      if (settings.language === "auto") applyLanguage();
    }
  }
  if (changes.theme && (changes.theme === "light" || changes.theme === "dark")) {
    if (changes.theme !== root.dataset.hostTheme) {
      for (const variable of hostVariables) root.style.removeProperty(variable);
      hostVariables.clear();
      root.dataset.hostTheme = changes.theme;
    }
    hostTheme = changes.theme;
  }
  if (changes.styles?.variables) {
    applyHostStyleVariables(changes.styles.variables);
    for (const variable of Object.keys(changes.styles.variables)) hostVariables.add(variable);
  }
  if (changes.theme) {
    applyTheme();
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
    if (initial.settings && settingsSaveInFlight === 0) {
      applySettings(initial.settings);
    }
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

applyTheme();
applyLanguage(true);
systemTheme.addEventListener("change", applyTheme);
window.addEventListener("languagechange", () => {
  if (settings.language === "auto") applyLanguage();
});

ui.settingsTrigger.addEventListener("click", openSettingsDialog);
ui.settingsClose.addEventListener("click", closeSettingsDialog);
ui.settingsDone.addEventListener("click", closeSettingsDialog);
ui.settingsDialog.addEventListener("cancel", (event) => {
  if (settingsPicking) event.preventDefault();
});
ui.settingsDialog.addEventListener("close", () => {
  commitDefaultProjectsDir();
  setSettingsSaveBadge("hidden");
});

for (const btn of ui.settingsThemeButtons) {
  btn.addEventListener("click", () => {
    const next = btn.dataset.settingTheme as ThemeSetting;
    if (next === settings.theme) return;
    void persistSettings({ theme: next });
  });
}
for (const btn of ui.settingsLanguageButtons) {
  btn.addEventListener("click", () => {
    const next = btn.dataset.settingLanguage as LanguageSetting;
    if (next === settings.language) return;
    void persistSettings({ language: next });
  });
}
for (const btn of ui.settingsAspectButtons) {
  btn.addEventListener("click", () => {
    const next = btn.dataset.settingAspect as AspectSetting;
    if (next === settings.defaultAspect) return;
    void persistSettings({ defaultAspect: next });
  });
}
for (const btn of ui.settingsRetentionButtons) {
  btn.addEventListener("click", () => {
    const next = Number(btn.dataset.settingRetention);
    if (!Number.isInteger(next) || next === settings.retentionCount) return;
    void persistSettings({ retentionCount: next });
  });
}
for (const btn of ui.settingsWidthButtons) {
  btn.addEventListener("click", () => {
    const next = Number(btn.dataset.settingVerifyWidth);
    if (!Number.isInteger(next) || next === settings.verifyWidth) return;
    void persistSettings({ verifyWidth: next });
  });
}
ui.settingsProjectsDir.addEventListener("input", () => {
  ui.settingsClearDir.hidden = !ui.settingsProjectsDir.value.trim();
});
ui.settingsProjectsDir.addEventListener("change", commitDefaultProjectsDir);
ui.settingsProjectsDir.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    commitDefaultProjectsDir();
  }
});
ui.settingsBrowseDir.addEventListener("click", () => void pickDefaultProjectsDir());
ui.settingsClearDir.addEventListener("click", () => {
  ui.settingsProjectsDir.value = "";
  ui.settingsClearDir.hidden = true;
  setSettingsDirStatus("");
  if (settings.defaultProjectsDir !== "") {
    void persistSettings({ defaultProjectsDir: "" });
  }
  ui.settingsProjectsDir.focus();
});
ui.doctorRun.addEventListener("click", () => void runDoctorCheck(false));
ui.doctorSetup.addEventListener("click", () => void runDoctorCheck(true));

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
  activeWorkspaceTab = null;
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
    notice(
      isZh() ? `连接 Antigravity 失败。${errorText(error)}` : `Failed to connect to Antigravity. ${errorText(error)}`,
      true,
    );
  }
}

void connect();
