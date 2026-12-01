# Export & Preview Architecture Audit

## Goal

Make exported output (`PDF`, `PNG`, and `JPEG`) match the preview layout as closely as possible while keeping the built-in PDF Viewer, Markdown Preview, and DOCX workflows production-hardened and crash-free.

## Pipeline Overview

```mermaid
flowchart LR
    MD["Markdown (.md)"] --> Render["markdownToHtml()"]
    Render --> Preview["Markdown Preview Webview"]
    Render --> Chrome["Shared Puppeteer Pool"]
    Chrome --> PDF["Atomic PDF Export"]
    Chrome --> IMG["Atomic PNG / JPEG Export"]
    PDF --> Viewer["Built-in PDF.js Viewer (In-Place Reload)"]
    MD --> DocxEngine["Semantic DOCX Engine"]
    DocxEngine --> Chrome
    DocxEngine --> DOCX["DOCX Output"]
```

## Current State (`v0.3.40+`)

### Strengths

- Preview rendering supports README-style safe HTML, horizontal badge rows, local relative image rewriting (`asWebviewUri`), syntax highlighting (`highlight.js`), GFM task lists, GitHub callouts, YAML frontmatter stripping, heading anchor IDs, two-way scroll sync, bundled Mermaid, offline KaTeX math, and code-block copy controls.
- Post-render HTML sanitization with per-render trusted placeholders protects against raw HTML XSS without corrupting Markdown blockquotes, callouts, KaTeX math, or code-block generics.
- PDF and image export share the same render-profile-aware `markdownToHtml()` renderer, theme model (`matchPreview` / `light` / `dark`), and width model (`matchPreview` / `fluid` / `readable`), plus print pagination rules, `<!-- pagebreak -->` support, and native PDF Outline (`outline: true`).
- Standalone HTML export (`mdxExporter.exportHtml`) and cancellable Batch Export (`batchExportPdf`, `batchExportDocx`) expand export workflows without external CLI dependencies.
- PDF and image exports write atomically via temporary files and handle stalled/offline external resources gracefully without hanging or corrupting open output files.
- PDF/PNG/JPEG exports and DOCX diagram rendering all reuse a shared Puppeteer browser pool with connection health checks and idle shutdown, closing pages reliably after each job.
- DOCX export supports HTML alignment containers, nested lists, task lists, GitHub callouts, `~~strikethrough~~`, `***bold-italic***`, inline image badges, `10s` remote image fetch timeouts, raster magic-byte validation, and diagram round-trip markers; `DOCX → Markdown` preserves GFM tables, ordered lists, and strikethrough.
- Browser detection supports explicit executable-path override (`browserExecutablePath`), environment variables, OS install paths, and `PATH` lookup.
- PlantUML rendering supports a configurable self-hosted server URL or empty-string fallback to keep source blocks visible offline.
- Built-in PDF Viewer bundles ESM `pdf.worker.min.js`, `cmaps/`, `standard_fonts/`, `wasm/`, and `iccs/`, uses same-origin `Blob` worker initialization + binary host fallback, supports `retainContextWhenHidden`, in-place reload, `ResizeObserver` fit-width recalculation, collapsible Outline sidebar, Fit page, Rotate 90°, Dark reading mode, system viewer shortcut, and scoped styles.
- Automated test suite (43 tests) covers unit/integration cases, light/dark visual regression snapshots (`pixelmatch`), DOCX round-trip, and cross-origin/fake-worker/binary-fallback PDF Viewer flows.

### Known Boundaries

1. Preview remains interactive (copy buttons, live theme switching) while exported files are intentionally non-interactive, so parity is visual rather than a literal DOM clone.
2. DOCX export is semantic rather than WYSIWYG, so it should not be treated as a pixel-identical preview target.
3. Full offline PlantUML rendering is not bundled (Java/Graphviz runtime); the supported offline modes are self-hosted `plantUmlServerUrl` or source-block fallback (`""`).

## Completed Phases

### Phases 1–5 (Preview / Export Parity)

- Unified render profile (`renderTarget`, `themeMode`, `contentWidth`) between preview and PDF/PNG/JPEG export.
- Unified Mermaid theming and `markdown-it` renderer rules for badge rows and code cards.
- Added `exportTheme`, `exportWidthMode`, `browserExecutablePath`, and `plantUmlServerUrl` settings.
- Added shared Puppeteer browser reuse, DOCX smoke/round-trip tests, and light/dark visual regression snapshots.

### Phase 6 (`v0.3.40` Production Hardening)

- Fixed PDF Viewer ESM worker & fake-worker fallback crash on VS Code Webviews.
- Bundled PDF.js `cmaps/`, `standard_fonts/`, `wasm/`, `iccs/` and offline KaTeX CSS/fonts (`out/katex/`).
- Added in-place PDF reload, binary fallback via `vscode.workspace.fs.readFile`, `ResizeObserver`, external link forwarding, and scoped viewer CSS.
- Hardened PDF/PNG/JPEG exports with atomic writes and offline timeout resilience.
- Eliminated Chromium page leaks in DOCX diagram rendering, added raster image validation and fetch timeouts, fixed local relative image paths in Markdown Preview, and added `pathToFileURL` `<base href>` encoding.
