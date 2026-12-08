# Diapo PPT Studio

[简体中文](./README.md) | **English**

> **Bring institutional `.pptx` / `.potx` templates, hybrid native + HTML slide authoring, real PowerPoint COM verification, and interactive side-pane review into one local-first Antigravity plugin.**

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![100% AI Generated](https://img.shields.io/badge/Code-100%25%20AI%20Generated-8b5cf6.svg)
![Platform: Windows](https://img.shields.io/badge/Platform-Windows%20%2B%20PowerPoint%20COM-0ea5e9.svg)
![Runtime: Antigravity Plugin](https://img.shields.io/badge/Antigravity-MCP%20App%20Plugin-10b981.svg)

<br />

![Diapo PPT Studio Interface Preview](./docs/hero-studio-en.png)

---

## Up Front

- **100% AI-Generated Disclosure**: All original code, scripts, side-pane UI, test suites, and demo assets authored for this project (excluding upstream third-party components listed in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)) are **100% AI-generated, with zero hand-written lines**.
- **Project Positioning**: This started as a **personal side project** born out of frustration with quirky institutional `.pptx` templates and blind AI layout edits. It solves real day-to-day academic and technical deck pain points, evolves on a casual schedule, and is shared openly — feel free to use it, fork it, or borrow any scripts you like.
- **Why "Diapo"**: Short for the French word *diapositive* (slide). Rather than saying a generic "make me a PPT", saying **"Use Diapo to…"** in chat reliably triggers this plugin's skill and MCP toolchain with near-zero ambiguity.

---

## Interactive Demos

### 1. New Project, Template Binding & Automated Verification

Create a project and bind a `.pptx` / `.potx` template right from the side pane (a decoupled copy is automatically saved under `template/`), then let `Diapo` inspect the template, clone masters, build the deck, and run real PowerPoint COM verification while the review canvas syncs automatically.

![New Project and Automated Verification Demo](./docs/demo-new-project-en.gif)

### 2. Shape Hotspots Inspection & Pin Hit-Testing

Switch to **Hotspots** to hover over underlying top-level PowerPoint shape bounds and `!!` Morph anchors; switch to **Pin** and click anywhere on the slide to automatically match the target shape and save a review note.

![Shape Hotspots and Pin Hit-Testing Demo](./docs/demo-hotspots-pin-en.gif)

### 3. Box Annotation → One-Click Relay to Agent & Partial Refresh

Draw a box directly over any area that needs adjustment and click **Send to Agent** to relay structured notes back to the conversation; the agent edits only the affected slide module, runs single-slide PowerPoint COM verification, and resolves the annotation.

![Side-Pane Box Annotation and Agent Loop Demo](./docs/demo-annotate-en.gif)

### 4. Before / After Wipe Comparison & Milestone Pinning

Enable **Compare** to drag the split handle or bottom wipe slider for pixel-level before/after inspection, mark the slide **Approved**, and pin key snapshots as permanent milestones.

![Before/After Wipe Comparison and Milestone Demo](./docs/demo-compare-en.gif)

### 5. Native OOXML Morph Transitions in the Output `.pptx`

Inject native `<p159:morph option="byObject"/>` transitions via `ppt_add_morph`: shapes sharing a `!!` prefix glide smoothly across slides while unnamed or duplicate template shapes get per-slide deduplicated names so nothing flies astray.

![Native OOXML Morph Slide Show Demo](./docs/demo-morph-transition-en.gif)

---

## What It Does

1. **Built for Real Institutional Templates (Never Fakes a Master From Scratch)**
   - Automatically copies your source `.pptx` / `.potx` into `template/` with SHA-256 provenance on project init, so moving or sharing a project folder never breaks dependencies.
   - Catalogs all masters, layouts, theme colors, and shape geometry; handles "dirty templates" containing corrupted sample slides by stripping unselected dirty slides and enforcing strict OPC validation without touching logos, headers, or master themes.
2. **Hybrid Authoring: Native Editable + 2x Transparent HTML Diagrams + Native Math + Morph**
   - Titles, body text, dual Latin/CJK fonts (`<a:latin>` + `<a:ea>`), tables, and speaker notes remain **100% native PowerPoint editable objects** — just double-click to edit.
   - Converts LaTeX directly into **native editable PowerPoint OMML equations** with automatic box-width fitting.
   - Renders complex architecture diagrams and infographics locally via headless Chrome/Edge into **2x Retina transparent PNGs** snapped cleanly inside the master safe zone.
   - Writes native `<p159:morph option="byObject"/>` transitions with `!!` named anchors and automatic non-anchor shape name deduplication to prevent decorative template shapes from flying across slides.
3. **Interactive IDE Side-Pane Review Studio (MCP App UI)**
   - Preview rendered slides right inside Antigravity with toggleable PowerPoint shape hotspots and `!!` Morph anchor overlays.
   - Annotate slides with **Pin** or **Box** notes that capture matched shape names and exact coordinates (in inches), then relay a structured Markdown revision checklist straight back to chat.
   - Built-in **Settings** dialog supporting light/dark/host theme, automatic or manual English/Chinese UI (`hostContext.locale → browser locale → English`), default projects folder, default aspect ratio, snapshot retention count, preview resolution, and one-click environment diagnostics (**Doctor**) — persisted settings apply to both the side pane and new AI conversations.
4. **Real Microsoft PowerPoint COM Verification (Zero-Repair Gate + Partial Refresh)**
   - Skips LibreOffice (and its CJK font/shadow rendering drift) by opening a read-only snapshot in desktop Microsoft PowerPoint with `Open2007(OpenAndRepair=False)` to catch structural defects and export true-to-life PNGs.
   - Supports `--slides` partial re-export so single-slide tweaks on large decks finish in seconds.
5. **Zero-Bloat Versioning (Text-Only Git + Per-Slide SHA-256 Deduplicated Snapshots)**
   - Plain-text sources (`src/`, `outline.md`, `brief.md`, `annotations.json`) are tracked automatically in local Git, keeping binary `.pptx` decks and preview images out of Git history.
   - Slide previews are deduplicated per slide by SHA-256 (unchanged slides cost 0 extra bytes), `.pptx` backups use a rolling retention window plus unlimited pinned milestones, and the side pane supports **Before / After wipe comparison** and safe one-click rollback.

---

## Requirements

- **OS**: **Windows 10 / 11** (real PowerPoint COM verification, native file/folder pickers, and local `MML2OMML.XSL` math conversion rely on Windows)
- **Microsoft PowerPoint**: Desktop edition (used for silent COM verification and PNG export)
- **Node.js**: `>= 22.0.0`
- **Python & `uv`**: Python `>= 3.11` and `uv` (on first run, the plugin initializes an isolated `.venv` from `uv.lock` inside its dedicated plugin data directory without polluting global Python)
- **Chrome or Edge**: Either browser installed locally (for headless HTML/SVG transparent diagram rendering)
- **Git** *(optional, recommended)*: Enables automatic source history and snapshot rollback

---

## Installation & Quick Start

This repository ships pre-built zero-dependency runtime bundles (`dist/server.mjs` and `dist/studio-ui.html`), so standard installation **does not require `npm install`**.

### 1. Clone into Your Antigravity Plugins Directory

```powershell
git clone https://github.com/kingrichsound/diapo-ppt-studio.git "$env:USERPROFILE\.gemini\config\plugins\agy-ppt-studio"
```

### 2. Enable the Plugin in Antigravity

Open Antigravity's Plugins Manager and enable **Diapo PPT Studio**. On first tool call, the plugin automatically checks your environment and initializes its isolated Python `.venv` (or ask the agent to run `ppt_doctor` first).

### 3. Mention `Diapo` Naturally in Chat

No need to memorize MCP tool names — simply mention **`Diapo`** (case-insensitive) in any new conversation to activate the workflow and toolchain:

- `Open the Diapo side pane so I can inspect the current deck and open review notes`
- `Use Diapo to create a presentation project under D:\MyDecks\demo with template D:\Templates\school.pptx, inspect the template first, and propose a 15-slide outline`
- `Use Diapo to resolve all open annotations from the side pane, run partial verification, and take a snapshot`

---

## Project Structure (Workspace v2)

Every presentation project is a self-contained, portable directory anchored by `<slug>.pptstudio.json`:

```text
my-presentation/
├── <slug>.pptstudio.json        # Workspace anchor (relative paths + template SHA-256)
├── brief.md                     # Context, audience, and core thesis
├── outline.md                   # Slide-by-slide outline & Morph continuity plan
├── template/                    # Local template copy, inspection JSON, and previews
├── src/
│   ├── build.py                 # Thin orchestrator that builds from scratch in slide order
│   ├── theme.py                 # Optional shared palette, layouts, and helpers
│   ├── slides/
│   │   └── s01_cover.py         # Modular slide entrypoints: build(presentation, ctx)
│   └── diagrams/                # Local HTML/SVG sources for high-res diagrams
├── assets/                      # Figures, charts, and rendered 2x transparent PNGs
├── output/
│   ├── deck.pptx                # Generated native PowerPoint deck
│   └── preview/                 # PowerPoint COM verified slide PNGs & contact sheet
└── .ppt-studio/
    ├── annotations.json         # Side-pane pin/box review notes
    └── snapshots/               # SHA-256 deduplicated previews, rolling backups & milestones
```

Reopening an existing workspace preserves its `src/build.py`. One-off clones can call `ppt_clone_template(project_dir=...)`, which updates `project.deckPath`. Inside `src/build.py`, `clone_template_slides(..., staged_deck)` clones selected template pages into a staging file and atomically replaces the output `.pptx` only after every slide module succeeds.

---

## Core MCP Tools

| Tool | Purpose |
| :--- | :--- |
| `ppt_open_studio` | Open or refresh the **Diapo PPT Studio** side pane (optionally focusing a slide) |
| `ppt_doctor` | Inspect local Python `.venv`, browser, PowerPoint COM, and Git dependencies |
| `ppt_project_init` / `ppt_project_context` | Initialize a Workspace v2 (respecting user default folder/aspect) or load context & settings |
| `ppt_inspect_template` / `ppt_clone_template` | Catalog template masters/layouts/geometry (with dirty-slide warnings) and clone selected pages |
| `ppt_run_build` / `ppt_render_graphic` | Run `src/build.py` (with `ppt_helpers` injected) and render 2x transparent PNG graphics |
| `ppt_add_morph` | Inject native OOXML Morph transitions with automatic non-anchor shape name deduplication |
| `ppt_verify_deck` | Strict OPC check + real PowerPoint COM verification (supports `--slides` partial refresh) |
| `ppt_snapshot_create` / `ppt_snapshot_restore` | Capture deduplicated snapshots, pin milestones, or safely restore prior versions |
| `ppt_annotation_resolve` | Mark side-pane annotations resolved and record resolution notes |

> **Security Note**: `ppt_run_build` executes the project's Python build scripts (such as `src/build.py`) locally inside the isolated `.venv`. Always inspect `src/` scripts before building an untrusted third-party workspace, just as you would for any executable code repository.

---

## Development & Testing

To modify the side-pane UI (`src/ui/`) or MCP server (`src/`):

```powershell
npm ci
npm run build   # Rebuild dist/studio-ui.html and dist/server.mjs
npm test        # Run the full automated test suite
```

After rebuilding, refresh the plugin's MCP server in Antigravity to pick up your changes.

---

## License & Acknowledgments

- Released under the **[MIT License](./LICENSE)**.
- Built on top of and inspired by several open-source projects (including Anthropic's `pptx` Skill, Lucide Icons, MCP SDK, `python-pptx`, and more). See **[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)** for complete attributions and license texts.
