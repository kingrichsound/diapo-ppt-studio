---
name: ppt-studio
description: Diapo PPT Studio — project-anchored PowerPoint production workflow with template inspection/cloning, native OMML/CJK helpers, headless transparent diagram rendering, Morph transitions, PowerPoint COM verification, deduplicated snapshots, and an interactive side-pane review & annotation UI. Trigger immediately whenever the user mentions Diapo (case-insensitive), or whenever creating, iterating, reviewing, or resuming a PPTX project.
---

# Diapo PPT Studio Workflow

All engine paths (`PLUGIN_ROOT`) and shared Python `.venv`/cache (`PLUGIN_DATA`) are managed internally by the `agy-ppt-studio_studio` MCP server. You only ever pass **user workspace paths** (project directory, template file, `.pptx` output, HTML diagram source).

## Core Workflow

1. **Initialize or Resume a Project Anchor**
   - Call `ppt_project_context(workspace_file?)` first to inspect user `settings` (`defaultProjectsDir`, `defaultAspect`, `verifyWidth`, etc.) or resume an active project (pass `project_dir` if a directory has one `*.pptstudio.json` anchor). Workspaces can be moved and reopened from their anchor while keeping their existing `src/build.py`. The context includes open annotations, recent Git commits, snapshot metadata, and user `settings`.
   - Call `ppt_project_init(project_dir?, title?, template_path?, aspect?)` to create a Workspace v2 and initialize local Git history. When the user does not specify a folder, omit `project_dir` if `settings.defaultProjectsDir` is set so Diapo creates `<YYYY-MM-DD>-<slug>` automatically under their default folder; if `defaultProjectsDir` is unset, pass an explicit `project_dir` in the current workspace (or ask the user). Omit `aspect` unless the user specifically requests a different ratio so `settings.defaultAspect` applies automatically. With `template_path`, Studio copies the `.pptx` or `.potx` into `template/` and records its SHA-256 digest and provenance in the anchor. The starter build and template tools use the local copy.

   ```text
   <slug>.pptstudio.json
   brief.md
   outline.md
   template/                  # Local template, inspection map, and preview/
   src/build.py
   src/theme.py               # Optional shared palette, layouts, and helpers
   src/slides/s01_cover.py
   src/diagrams/
   assets/
   output/preview/            # Decks go in output/
   .ppt-studio/annotations.json
   .ppt-studio/snapshots/      # history.json, blobs/, decks/
   ```

2. **Inspect & Clone Template**
   - Call `ppt_inspect_template(project_dir)` to catalog the bound template's masters, layouts, theme colors, shape geometry and typography, and dirty-slide warnings. The map is written to `template/<stem>-<ext>.template-map.json`. For a standalone template, pass `template_path`.
   - Use `clone_template_slides` inside `src/build.py` for repeatable template-based builds. For a one-off clone, call `ppt_clone_template(project_dir, pages, out_path, fill_json?)`. Providing `project_dir` updates `project.deckPath` to the clone output. For standalone cloning, pass `template_path`.

3. **Build Slides with `ppt_helpers.py` & `ppt_render_graphic`**
   - Plan slide-by-slide continuity in `outline.md` (including visual anchors for Morph).
   - Keep `src/build.py` to about 40 lines. It initializes the presentation, calls each slide module's `build(presentation, ctx)` in numeric order, and saves the deck. For decks of six or more slides, avoid a 1,000-line build script. Put shared palette and layout constants and reusable card and header helpers in `src/theme.py`. Write focused modules under `src/slides/s01_*.py`, `s02_*.py`, and so on, with 1–3 slides and roughly 60–150 lines per module.
   - Scripts run through `ppt_run_build(project_dir)` can import `ppt_helpers` directly, including `clone_template_slides`, `set_run_font`, `replace_text_preserve_style`, `add_flat_card`, `add_textbox`, `style_table`, `add_omml_equation`, `dedupe_shape_names`, and `strip_slide_timing`.
   - When selecting template pages, import `clone_template_slides` from `ppt_helpers`. Inside the starter build's `try` block, call `clone_template_slides(root / template["file"], [1, 2, 4, 4], staged_deck)` and load it with `presentation = Presentation(str(staged_deck))`. The build saves to the staging file and atomically replaces the output deck after all modules succeed. The helper accepts a comma-separated string or a sequence of 1-based source pages. Optional `fills={1: {0: "New title"}}` uses 1-based output slide numbers and template placeholder indexes. Both keys accept integers or numeric strings.
   - For decks of eight or more slides, establish `outline.md`, `src/theme.py`, and any template page map first. Subagents can then author independent `src/slides/sXX_*.py` modules in parallel. Run one `ppt_run_build(project_dir)` pass with the assets prepared. Aim for under one second in a warm Python environment.
   - To resolve a side-pane annotation on a specific slide, read and edit only the corresponding `src/slides/sXX_*.py` module. Run `ppt_run_build(project_dir)` again and verify the affected slides with `ppt_verify_deck(..., slides="...")`.
   - Render complex diagrams with `ppt_render_graphic(input_html, out_png, width?, height?, scale?, transparent?)`.

4. **Polish with Native Morph Transitions**
   - Unless the user prefers static slides or another specific transition, replace generic built-in template transitions with smooth native Morph using `ppt_add_morph(input_pptx, out_pptx?, in_place?, duration?, slides?, anchored_only?, dedupe_names?)`.
   - For intentional motion (steady headers, sliding progress pills, expanding cards), set shared `!!`-prefixed shape names (`shape.name = "!!nav-pill"`) on consecutive slides in their slide modules, and pass `dedupe_names: true` so unrelated template shapes never fly across slides.
   - Only enable `anchored_only: true` when consecutive slides actually share `!!` anchors; otherwise omit `anchored_only` (keep `dedupe_names: true`) so slides still receive smooth Morph instead of matching 0 pages.

5. **Verify, Snapshot & Review in Side Pane**
   - Call `ppt_verify_deck(deck_path, project_dir?, slides?, width?, create_snapshot?, snapshot_note?)`.
     - Use `slides` (e.g. `"7"` or `"3,7-9"`) for fast intra-slide edits; run full verification (omit `slides`) after adding/deleting/reordering slides or before final delivery.
     - Omit `width` unless the user specifically requests a different export resolution so `settings.verifyWidth` applies automatically.
   - Call `ppt_open_studio(workspace_file?)` or pass `project_dir` to open or refresh the **Diapo PPT Studio** side pane. The user can inspect slides, toggle shape overlays, add pin or box annotations, compare snapshots, lock milestones, and send annotated feedback to the chat.
   - After addressing user annotations, mark them done with `ppt_annotation_resolve(project_dir, annotation_ids, resolution_note?)` and capture a new snapshot (`ppt_snapshot_create`) so the user can visually compare the diff in the side pane.

6. **Snapshots & Rollback (Zero Bloat)**
   - Automatic Git versioning tracks `src/`, `outline.md`, `brief.md`, `template/*.template-map.json`, and `.ppt-studio/annotations.json` (plus `.gitignore` and `<slug>.pptstudio.json` on init). Binary decks, previews, template `.pptx`/`.potx` copies, and `.ppt-studio/snapshots/` stay out of Git.
   - Preview thumbnails in `.ppt-studio/snapshots/blobs/` are deduplicated by per-slide SHA-256 — unchanged slides cost 0 extra bytes.
   - `.pptx` backups use a rolling window (default: latest 5 non-milestone snapshots) plus unlimited user-pinned milestones (`milestone: true`).
   - Restore any snapshot or milestone with `ppt_snapshot_restore(project_dir, snapshot_id)`. Git-backed restore restores tracked sources and removes untracked, non-ignored `s*.py` entrypoints directly under `src/slides/`, ignoring case. Run full visual verification after restoring to refresh live previews before taking another snapshot.
