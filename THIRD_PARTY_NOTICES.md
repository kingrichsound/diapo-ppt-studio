# Third-Party Notices

Diapo PPT Studio (`agy-ppt-studio`) is licensed under the MIT License (see [`LICENSE`](./LICENSE)).

This repository also vendors, bundles, or depends on third-party open-source software and assets. Each component listed below remains subject to its own copyright notice and license terms.

---

## 1. Vendored Upstream Code & Assets (Included in This Repository)

### 1.1 Anthropic `pptx` Skill (`skills/pptx/`)

- **Source**: [anthropics/skills](https://github.com/anthropics/skills) (`skills/pptx/`, commit `6e83444ffacecd38b93d1be8381967de84a427f6`)
- **License**: Apache License, Version 2.0
- **Copyright**: Anthropic, PBC and contributors
- **Status**: Redistributed verbatim without modification from the pinned upstream commit.
- **Full License Text**: Retained at [`skills/pptx/LICENSE.txt`](./skills/pptx/LICENSE.txt).

> Note: Upstream `anthropics/skills` includes a repository-wide `THIRD_PARTY_NOTICES.md` covering tools and fonts used by other skills in that repository (such as FFmpeg and OFL fonts). Those files are not included in `skills/pptx/` or redistributed by Diapo PPT Studio.

### 1.2 OOXML & Markup Compatibility Schemas (`skills/pptx/scripts/office/schemas/`)

Redistributed as part of `skills/pptx/` for Open Packaging Conventions (OPC) and OOXML validation:

- **ECMA-376 / ISO/IEC 29500-4 & Microsoft Office XSD Schemas** (`ecma/`, `ISO-IEC29500-4_2016/`, `microsoft/`): Standard OOXML schema definitions redistributed via `anthropics/skills`.
- **Markup Compatibility Schema (`mce/mc.xsd`)**: Derived from `markup-compatibility-2006-MINIMAL.xsd` in [plutext/docx4j](https://github.com/plutext/docx4j) (Apache License, Version 2.0), as noted in the file header.

### 1.3 Inline UI Icons (`src/ui/index.html`)

- **Source**: [Lucide Icons](https://github.com/lucide-icons/lucide) (with portions derived from [Feather Icons](https://github.com/feathericons/feather))
- **License**: ISC License (Lucide) / MIT License (Feather Icons)
- **Copyright**:
  - Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
  - All other copyright (c) for Lucide are held by Lucide Contributors 2022.
- **Usage**: Selected 24x24 stroke icon paths are inlined in `<svg class="icon-library">` in `src/ui/index.html` and compiled into `dist/studio-ui.html`.

---

## 2. Bundled JavaScript / TypeScript Dependencies

The pre-built runtime artifacts shipped in this repository (`dist/server.mjs` and `dist/studio-ui.html`) bundle code from the following npm packages (verified from the `esbuild` bundle graph):

| Package | Version | Bundled In | License | Copyright / Author | Repository |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `@modelcontextprotocol/sdk` | `1.32.2` | `dist/server.mjs`, `dist/studio-ui.html` | MIT | Copyright (c) 2024 Anthropic, PBC | https://github.com/modelcontextprotocol/typescript-sdk |
| `@modelcontextprotocol/ext-apps` | `1.7.5` | `dist/studio-ui.html` | MIT / Apache-2.0* | Copyright (c) 2024-2025 Model Context Protocol a Series of LF Projects, LLC. | https://github.com/modelcontextprotocol/ext-apps |
| `zod` | `3.25.76` | `dist/server.mjs`, `dist/studio-ui.html` | MIT | Copyright (c) 2025 Colin McDonnell | https://github.com/colinhacks/zod |
| `zod-to-json-schema` | `3.25.2` | `dist/server.mjs`, `dist/studio-ui.html` | ISC | Copyright (c) 2020, Stefan Terdell | https://github.com/StefanTerdell/zod-to-json-schema |
| `ajv` | `8.20.0` | `dist/server.mjs` | MIT | Copyright (c) 2015-2021 Evgeny Poberezkin | https://github.com/ajv-validator/ajv |
| `ajv-formats` | `3.0.1` | `dist/server.mjs` | MIT | Copyright (c) 2020 Evgeny Poberezkin | https://github.com/ajv-validator/ajv-formats |
| `fast-deep-equal` | `3.1.3` | `dist/server.mjs` | MIT | Copyright (c) 2017 Evgeny Poberezkin | https://github.com/epoberezkin/fast-deep-equal |
| `json-schema-traverse` | `1.0.0` | `dist/server.mjs` | MIT | Copyright (c) 2017 Evgeny Poberezkin | https://github.com/epoberezkin/json-schema-traverse |
| `fast-uri` | `3.1.9` | `dist/server.mjs` | BSD-3-Clause | Copyright (c) 2011-2021, Gary Court; Copyright (c) 2021-present The Fastify team | https://github.com/fastify/fast-uri |

\* `@modelcontextprotocol/ext-apps` (`1.7.5`) includes the following licensing transition notice in its `LICENSE` file (only runtime JS code is bundled into `dist/studio-ui.html`; no upstream documentation files are redistributed):

```text
The MCP project is undergoing a licensing transition from the MIT License to the Apache License, Version 2.0 ("Apache-2.0"). All new code and specification contributions to the project are licensed under Apache-2.0. Documentation contributions (excluding specifications) are licensed under CC-BY-4.0.

Contributions for which relicensing consent has been obtained are licensed under Apache-2.0. Contributions made by authors who originally licensed their work under the MIT License and who have not yet granted explicit permission to relicense remain licensed under the MIT License.

No rights beyond those granted by the applicable original license are conveyed for such contributions.

Creative Commons Attribution 4.0 International (CC-BY-4.0)
Documentation in this project (excluding specifications) is licensed under CC-BY-4.0. See https://creativecommons.org/licenses/by/4.0/legalcode for the full license text.
```

Both code license terms are reproduced in [`LICENSE`](./LICENSE) (MIT) and [`skills/pptx/LICENSE.txt`](./skills/pptx/LICENSE.txt) (Apache-2.0).

### Build-Only Tooling (Not Bundled in `dist/`)

| Package | Version | License | Copyright | Repository |
| :--- | :--- | :--- | :--- | :--- |
| `esbuild` | `0.25.12` | MIT | Copyright (c) 2020 Evan Wallace | https://github.com/evanw/esbuild |

---

## 3. Python Runtime Dependencies (`pyproject.toml` & `uv.lock`)

These packages are not vendored in this repository; they are installed into the local plugin virtual environment on demand by `uv` from `pyproject.toml` and `uv.lock`:

| Package | Locked Version | Type | License | Copyright / Author | Repository |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `python-pptx` | `1.0.2` | Direct | MIT | Copyright (c) 2013 Steve Canny | https://github.com/scanny/python-pptx |
| `Pillow` | `13.0.0` | Direct | MIT-CMU | Copyright (c) 1997-2011 Secret Labs AB; 1995-2011 Fredrik Lundh and contributors; 2010 Jeffrey 'Alex' Clark and contributors | https://github.com/python-pillow/Pillow |
| `defusedxml` | `0.7.1` | Direct | PSF-2.0 | Christian Heimes / Python Software Foundation | https://github.com/tiran/defusedxml |
| `lxml` | `6.2.1` | Direct | BSD-3-Clause | Copyright (c) 2004 Infrae | https://github.com/lxml/lxml |
| `XlsxWriter` | `3.3.5` | Transitive | BSD-2-Clause | Copyright (c) 2013-2026, John McNamara | https://github.com/jmcnamara/XlsxWriter |
| `typing-extensions` | `4.16.0` | Transitive | PSF-2.0 | Python Software Foundation and contributors | https://github.com/python/typing_extensions |

---

## 4. External Local Tools (Not Bundled or Redistributed)

Diapo PPT Studio invokes user-installed tools on the local machine when available; none of these tools are bundled or redistributed by this plugin:

- **Microsoft PowerPoint** (Windows COM automation for slide verification/PNG export, and optional local `MML2OMML.XSL` lookup for LaTeX-to-OMML conversion) — proprietary software governed by Microsoft's license terms.
- **Google Chrome / Microsoft Edge** — invoked in headless mode by `engine/render-graphic.mjs` for HTML/SVG diagram rendering.
- **Node.js**, **Python**, **uv**, **Git** — standard runtime and version-control tools.

---

## 5. Related First-Party Design Reference

- **Codex Overseer (`agy-whip-codex`)** — [kingrichsound/agy-whip-codex](https://github.com/kingrichsound/agy-whip-codex), MIT License, Copyright (c) 2026 kingrichsound. Referenced for the Light/Dark theme token system and borderless side-pane UI layout.

---

## 6. Reproduced Third-Party License Texts (Bundled / Inlined Components)

### ISC License (`zod-to-json-schema`, Lucide Icons)

```text
ISC License

Copyright (c) 2020, Stefan Terdell (zod-to-json-schema)
Copyright (c) 2022, Lucide Contributors (Lucide Icons)

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

### BSD 3-Clause License (`fast-uri`)

```text
Copyright (c) 2011-2021, Gary Court until https://github.com/garycourt/uri-js/commit/a1acf730b4bba3f1097c9f52e7d9d3aba8cdcaae
Copyright (c) 2021-present The Fastify team <https://github.com/fastify/fastify#team>
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:
    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above copyright
      notice, this list of conditions and the following disclaimer in the
      documentation and/or other materials provided with the distribution.
    * The names of any contributors may not be used to endorse or promote
      products derived from this software without specific prior written
      permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDERS AND CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### MIT License (`@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`, `zod`, `ajv`, `ajv-formats`, `fast-deep-equal`, `json-schema-traverse`, Feather Icons)

The MIT License terms are identical to [`LICENSE`](./LICENSE), with each package's respective copyright holder as listed in Sections 1 and 2 above.

### Apache License, Version 2.0 (`anthropics/skills` `skills/pptx/`, `@modelcontextprotocol/ext-apps` Apache-2.0 contributions, `docx4j` `mc.xsd`)

The full text of the Apache License, Version 2.0 is provided in [`skills/pptx/LICENSE.txt`](./skills/pptx/LICENSE.txt).
