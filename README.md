# Diapo PPT Studio

**简体中文** | [English](./README.en.md)

> **把学校/机构原版 `.pptx` 模板、混合编排引擎、真机 PowerPoint 验片与 IDE 侧边栏审片批注，揉进一个本地优先的 Antigravity 插件里。**

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![100% AI Generated](https://img.shields.io/badge/Code-100%25%20AI%20Generated-8b5cf6.svg)
![Platform: Windows](https://img.shields.io/badge/Platform-Windows%20%2B%20PowerPoint%20COM-0ea5e9.svg)
![Runtime: Antigravity Plugin](https://img.shields.io/badge/Antigravity-MCP%20App%20Plugin-10b981.svg)

<br />

![Diapo PPT Studio 主界面预览](./docs/hero-studio.png)

---

## 先说在前面

- **100% AI 生成声明**：本项目的全部原创代码、脚本、侧边栏界面、测试用例及演示素材（除 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) 中列出的第三方开源组件外）均 **100% 由 AI 协同生成，不含任何一行手工编写的代码**。
- **项目定位**：这是一个因为做汇报被“奇葩原版 `.pptx` 模板”和“让 AI 盲改排版”折磨够了之后，顺手搓出来的**个人自用小玩具**。初衷是解决自己日常做学术/技术 PPT 时的真实痛点，随缘迭代、按需折腾，欢迎拿去玩、二改或者拆走里面的脚本。
- **为什么叫 Diapo**：取自法语 *diapositive*（幻灯片）的简称。相比泛泛地说“帮我做个 PPT”，在对话里直接提一句 **“用 Diapo 帮我……”**，能让 Agent 几乎零误判地自动唤起本插件的技能与工具链。

---

## 交互演示

### 1. 新建工程、绑定模板与对话流自动建档验片

在侧边栏新建工程并选择 `.pptx` / `.potx` 模板（副本自动解耦拷贝至工程 `template/` 目录），随后在对话中让 `Diapo` 完成模板建档、母版克隆、构建与真机验片，审片画布自动同步。

![新建工程与自动建档验片](./docs/demo-new-project.gif)

### 2. 形状热区巡检与插图钉命中

切换「形状热区」即可悬停查看底层 PowerPoint 顶层形状边界与 `!!` Morph 锚点；切换「插图钉」点击任意位置即可自动关联命中的形状并保存批注。

![形状热区巡检与插图钉命中](./docs/demo-hotspots-pin.gif)

### 3. 框选批注 → 一键回传给 Agent 改稿与局部快检

在画布上直接框选需要微调的区域，一键点击「发给 Agent 修改」将结构化批注发回对话流；Agent 修改脚本后仅对目标页执行单页 PowerPoint COM 快检并自动销项。

![侧边栏框选批注与 Agent 闭环演示](./docs/demo-annotate.gif)

### 4. Before / After 滑块对比 & 锁定里程碑

开启「对比版本」即可拖动分屏滑块或底部比例条逐像素核对修改前后差异，确认无误后标记「本页通过」并将关键快照锁定为永久里程碑。

![Before/After 滑块对比与里程碑快照演示](./docs/demo-compare.gif)

### 5. 成品 `.pptx` 原生 OOXML Morph 放映效果

通过 `ppt_add_morph` 为生成文稿注入原生 `<p159:morph option="byObject"/>` 转场：共享 `!!` 前缀形状跨页丝滑过渡，非锚点重名碎形状自动加页号前缀去重防乱飞。

![成品 PPTX 原生 Morph 放映效果](./docs/demo-morph-transition.gif)

---

## 它能干什么

1. **专治学校 / 机构原版模板（不从零假冒母版）**
   - 建项时自动将原 `.pptx` / `.potx` 拷贝进工程 `template/` 并记录 SHA-256，移动或分享工程目录不丢依赖。
   - 全量建档母版、版式、配色与形状几何；遇到自带损坏示例页的“脏模板”时，自动容错剥离未选中脏页并通过严格 OPC 校验，绝不破坏原模板校徽、页眉与母版主题。
2. **原生可编辑 + HTML 透明图 + 原生公式 + Morph 混合制作**
   - 标题、正文、中英双字体（`<a:latin>` + `<a:ea>`）、表格、讲稿全部保持 **PowerPoint 原生可编辑对象**，双击即可改字。
   - 内置 LaTeX → **PowerPoint 原生可编辑 OMML 公式**转换与框宽自适应。
   - 复杂架构图/信息图可通过本地无头 Chrome/Edge 渲染为 **2x Retina 透明 PNG** 外挂，精准塞进正文安全区。
   - 自动写入原生 `<p159:morph option="byObject"/>` 平滑切换，支持 `!!` 命名锚点跨页衔接，并自动为非锚点重名碎形状加页号前缀去重，防止模板装饰块跨页乱飞。
3. **IDE 侧边栏可视化审片台（MCP App UI）**
   - 直接在 Antigravity 侧边栏看图、叠加显示底层形状热区与 `!!` 锚点。
   - 支持**插图钉**与**框选区域**两种批注方式，自动命中底层形状名与精确坐标，一键打包成结构化 Markdown 修改清单发回对话流让 Agent 按页销项。
   - 内置设置弹窗：支持浅色/深色/跟随宿主主题、自动/中英文界面切换、默认工程目录、默认画幅、快照保留数、验片清晰度与一键环境自检（Doctor），持久化配置同时对侧边栏与新会话 AI 工具生效。
4. **真机 PowerPoint COM 验片（零修复强检 + 局部快刷）**
   - 不依赖容易出现中文字体/阴影偏差的 LibreOffice，直接调用本机 Microsoft PowerPoint 以 `Open2007(OpenAndRepair=False)` 只读打开检错并导出真机预览图。
   - 支持 `--slides` 单页/局部增量重导，大稿件微调不必每次等全量导出。
5. **零膨胀版本管理（纯文本 Git + 单页 SHA-256 去重快照）**
   - `src/`、大纲、批注等纯文本自动走 Git 追踪，大体积 `.pptx` 与预览图绝不污染 Git 历史。
   - 历史预览按单页 SHA-256 去重（未改动的页面 0 额外体积），`.pptx` 备份走滚动保留窗口 + 无限里程碑锁定，支持侧边栏 **Before / After 滑块对比**与一键安全回滚。

---

## 环境要求

- **操作系统**：**Windows 10 / 11**（真机验片、原生文件选择器与本机 `MML2OMML.XSL` 查找依赖 Windows）
- **Microsoft PowerPoint**：桌面版（用于 COM 静默验片与真机导出 PNG）
- **Node.js**：`>= 22.0.0`
- **Python & `uv`**：Python `>= 3.11` 与 `uv`（首次运行时插件会自动按 `uv.lock` 在插件专属数据目录初始化隔离 `.venv`，不污染全局 Python）
- **Chrome 或 Edge**：本机任一即可（用于无头渲染 HTML/SVG 透明架构图）
- **Git**（可选，推荐）：用于工程纯文本历史记录与快照回滚

---

## 安装与上手

本仓库已内置编译好的零依赖单文件运行产物（`dist/server.mjs` 与 `dist/studio-ui.html`），普通安装**无需执行 `npm install`**。

### 1. 克隆到 Antigravity 插件目录

```powershell
git clone https://github.com/kingrichsound/diapo-ppt-studio.git "$env:USERPROFILE\.gemini\config\plugins\agy-ppt-studio"
```

### 2. 在 Antigravity 中启用插件

打开 Antigravity 的插件管理页，启用 **Diapo PPT Studio**。首次调用工具时会自动检查环境并初始化隔离 Python 依赖（也可以直接让 Agent 先跑一次 `ppt_doctor` 自检）。

### 3. 在对话里直接提 `Diapo` 即可唤起

无需背工具名，在任意新对话里自然地提到 **`Diapo`**（不区分大小写）即可自动加载对应工作流与工具：

- `用 Diapo 打开侧边栏，看看当前工程的预览和未解决批注`
- `用 Diapo 在 D:\MyDecks\demo 新建一个汇报工程，绑定我的模板 D:\Templates\school.pptx，先建档再给出一份 15 页大纲`
- `用 Diapo 把我在侧边栏留的待处理批注全部改完，做一次局部验片并拍个快照`

---

## 工程目录结构（Workspace v2）

每个 PPT 工程都是完全独立、可整文件夹随手移动的自包含目录：

```text
my-presentation/
├── <slug>.pptstudio.json        # 工作区锚点（全相对路径 + 模板 SHA-256 摘要）
├── brief.md                     # 汇报背景、受众与核心论点
├── outline.md                   # 逐页大纲与 Morph 视觉衔接规划
├── template/                    # 自动拷贝的模板本地副本、建档 JSON 与预览图
├── src/
│   ├── build.py                 # 每次从头构建，按页码调用幻灯片模块
│   ├── theme.py                 # 可选的共享配色、版式与辅助函数
│   ├── slides/
│   │   └── s01_cover.py         # 封面模块，入口为 build(presentation, ctx)
│   └── diagrams/                # 本地 HTML/SVG 高阶图示源码
├── assets/                      # 实验图、素材与渲染好的 2x 透明 PNG
├── output/
│   ├── deck.pptx                # 生成的原生 PowerPoint 成品
│   └── preview/                 # 真机 PowerPoint 验片导出的单页 PNG 与总览图
└── .ppt-studio/
    ├── annotations.json         # 侧边栏图钉/框选批注记录
    └── snapshots/               # 单页 SHA-256 去重快照、滚动备份与锁定里程碑
```

重新打开已有工作区会保留原有的 `src/build.py`。单次克隆可调用 `ppt_clone_template(project_dir=...)`，它会更新 `project.deckPath`。在构建中使用 `clone_template_slides(..., staged_deck)`，会先把模板页克隆到临时文件，所有模块构建成功后再原子替换成品。

---

## 核心 MCP 工具一览

| 工具名 | 作用 |
| :--- | :--- |
| `ppt_open_studio` | 打开或刷新 **Diapo PPT Studio** 侧边栏（可聚焦指定页） |
| `ppt_doctor` | 检查本机 Python `.venv`、浏览器、PowerPoint COM 与 Git 依赖 |
| `ppt_project_init` / `ppt_project_context` | 初始化 Workspace v2（自动拷贝模板）或恢复已有工程上下文 |
| `ppt_inspect_template` / `ppt_clone_template` | 对模板全量建档（含脏页警告）并按页序安全克隆 |
| `ppt_run_build` / `ppt_render_graphic` | 执行 `src/build.py`（自动注入 `ppt_helpers`）与无头渲染 2x 透明 PNG |
| `ppt_add_morph` | 注入原生 OOXML Morph 过渡并支持非锚点防重名去重 |
| `ppt_verify_deck` | OPC 强检 + PowerPoint COM 真机验片（支持 `--slides` 局部快刷） |
| `ppt_snapshot_create` / `ppt_snapshot_restore` | 创建去重快照、锁定里程碑或安全回滚历史版本 |
| `ppt_annotation_resolve` | 标记侧边栏批注为已解决并记录处理说明 |

> 安全提示：`ppt_run_build` 会在本机隔离 `.venv` 中直接执行工程内的 Python 构建脚本（如 `src/build.py`）；打开外来第三方工作区前请像对待普通可执行代码仓库一样先审阅 `src/` 脚本。

---

## 二次开发与测试

如果你想修改侧边栏 UI（`src/ui/`）或 MCP 服务端（`src/`）：

```powershell
npm ci
npm run build   # 重新打包 dist/studio-ui.html 与 dist/server.mjs
npm test        # 运行全套自动化测试
```

修改完成后在 Antigravity 中刷新插件 MCP 服务即可生效。

---

## 开源协议与致谢

- 本项目采用 **[MIT License](./LICENSE)** 开源。
- 仓库中包含或引用了若干优秀开源项目（如 Anthropic `pptx` Skill、Lucide Icons、MCP SDK、`python-pptx` 等），完整版权与许可证清单见 **[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)**。
