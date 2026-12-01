# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Syntax highlighting (`highlight.js`)** for 35+ languages in Markdown Preview, PDF, PNG, JPEG, and HTML exports with light/dark theme palettes
- **Two-way scroll sync** between the VS Code Markdown editor and Live Preview panel (`data-source-line` mapping)
- **Heading anchor IDs** (Unicode-friendly with deduplication) plus clickable `#anchor`, external, and relative `.md` links inside Markdown Preview
- **GFM task lists** (`- [x]`, `- [ ]`), **GitHub-style callouts** (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`), **YAML frontmatter stripping**, **print pagination rules**, manual `<!-- pagebreak -->` markers, and native **PDF Document Outline (`outline: true`)**
- **PDF Viewer toolbar upgrades**: collapsible **Document Outline sidebar**, **Fit page** (`#fitPage`), **Rotate 90°** (`#rotateBtn`), **Dark reading mode** toggle (`#darkModeBtn`), and **Open in system viewer / Print** (`#openSystemBtn`)
- **DOCX enhancements**: HTML `<table>`, `<ol>`, and `<del>`/`<s>` conversion in `DOCX → Markdown`; nested lists, task lists, GitHub callouts, `~~strikethrough~~`, `***bold-italic***`, and frontmatter stripping in `Markdown → DOCX`
- **Export to Standalone HTML** (`mdxExporter.exportHtml`) with inlined KaTeX CSS and zero browser requirement
- **Batch Export** (`mdxExporter.batchExportPdf`, `mdxExporter.batchExportDocx`) for folders and multi-selected Markdown files with cancellable progress reporting

## [0.3.40] - 2026-11-30

### Added

- Bundled PDF.js `cmaps/`, `standard_fonts/`, `wasm/`, and `iccs/` assets for full Vietnamese/CJK CID font, standard-14 font, JPEG2000, and ICC profile support in the built-in PDF viewer
- Offline bundled KaTeX stylesheet and `.woff2` fonts (`out/katex/`) with server-side `katex.renderToString()` rendering
- Seamless in-place PDF reload (`postMessage`) preserving page number, zoom scale, scroll position, and active search query when a PDF is overwritten
- Automatic binary data fallback (`vscode.workspace.fs.readFile`) in the PDF viewer when `vscode-resource` URL fetches fail (e.g. non-`file:` URIs, symlinks, CORS/401)
- `ResizeObserver` in the PDF viewer to recalculate `page-width` / `page-fit` / `auto` zoom on pane resize and guard against zero-width hidden tabs
- External hyperlink delegation (`http:`, `https:`, `mailto:`) from the PDF viewer to `vscode.env.openExternal`
- Active `.docx` tab detection when running DOCX conversion commands from the Command Palette
- Automated regression tests covering cross-origin PDF loading, blocked Web Worker fallback, host binary fallback, pane resize, in-place reload, KaTeX rendering, base href encoding, and DOCX raster image validation

### Changed

- Built `pdf.worker.min.js` as an ESM bundle (preserving `export { WorkerMessageHandler }`) and loaded it via a same-origin `Blob` URL with direct-URL fallback
- Enabled `retainContextWhenHidden: true` and `disableRange`/`disableStream` on the built-in PDF viewer to eliminate reload flashes when switching tabs and prevent VS Code range-request errors
- Updated PDF/PNG/JPEG exports to write atomically via temporary files and recover gracefully from offline/stalled external resources
- Updated DOCX diagram rendering to reuse the shared Puppeteer export browser via `withSharedExportPage` and always close diagram pages
- Replaced unscoped CSS selectors in the PDF viewer stylesheet with scoped `.toolbar` / `.message-panel` rules to avoid interfering with PDF form fields

### Fixed

- Fixed critical PDF viewer crash (`Cannot read properties of undefined (reading 'setup')`) when Web Workers fell back to fake worker mode in VS Code Webviews
- Fixed CSP blocking PDF.js dynamic `FontLoader` styles and KaTeX inline `<span>` styles
- Fixed PDF viewer search race condition when pressing `Enter` before the input debounce timer elapsed
- Fixed local relative `<img src="...">` paths not rendering in Markdown Preview by rewriting them to `webview.asWebviewUri(...)`
- Fixed broken `<base href>` encoding on Windows paths and directories containing spaces or `#` characters
- Fixed potential DOCX corruption when Markdown linked to remote SVG badges (e.g. `img.shields.io`) by validating raster image magic bytes and adding a `10s` network timeout

## [0.3.39] - 2026-07-16

### Added

- Clean build script (`scripts/clean.mjs`) and comprehensive PDF viewer automated test suite
- Nonce-based CSP, improved toolbar layout, and accessibility enhancements in the PDF viewer

### Changed

- Added update debouncing (`150ms`) to the Markdown Preview panel to reduce redundant re-renders
- Improved PDF viewer visual styling and responsive controls

## [0.3.38] - 2026-04-25

### Fixed

- Fixed PDF viewer text selection layer behavior

## [0.3.37] - 2026-04-03

### Changed

- Updated keyboard shortcuts (`Ctrl+K V`, `Ctrl+Alt+P`, `Ctrl+Alt+D`) and refreshed README documentation

## [0.3.34] - [0.3.36]

### Added

- Base64-encoded Mermaid source attributes and improved HTML sanitization for complex diagrams
- Bundled local Mermaid loading with pinned CDN fallback
- Visual regression test suite with committed light/dark PNG baselines and update script

## [0.3.31] - [0.3.33]

### Added

- Export render profile settings (`mdxExporter.exportTheme` and `mdxExporter.exportWidthMode`)
- Horizontal badge/image row grouping via `markdown-it` token rules and preview-matched code block cards

### Fixed

- Fixed Mermaid preview sanitization for escaped diagram sources (such as class diagrams with angle brackets)

## [0.3.22] - [0.3.30]

### Added

- `sanitize-html` integration for safer Markdown HTML rendering
- HTML alignment container support (`<div align="center">`, `<center>`, `<details>`) across preview and DOCX export
- Theme-aware Mermaid styling for light and dark VS Code themes
- Shared Puppeteer browser session reuse with idle shutdown for faster consecutive PDF/PNG/JPEG exports
- Configurable `mdxExporter.browserExecutablePath` and `mdxExporter.plantUmlServerUrl` settings

## [0.3.21] - 2026-02-14

### Added

- `allowRawHtmlInPreview` setting to disable raw HTML rendering in preview by default
- `allowUnsafeEvalInPreview` setting to opt into `unsafe-eval` for preview CSP compatibility
- Automated tests for markdown table parsing, inline link parsing, and image dimension detection

### Changed

- Markdown preview now scopes webview local resource roots to extension/workspace/document/style paths
- Markdown preview now uses nonce-based CSP for generated inline scripts/styles
- DOCX export reuses a shared browser instance for diagram rendering to improve performance
- DOCX image export now keeps aspect ratio for PNG/JPEG sources when dimensions are available
- DOCX inline links now export as clickable hyperlinks

### Fixed

- Prevented potential infinite wait while rendering Mermaid in PDF/PNG/JPEG export
- Hardened auto-publish workflow to avoid force push/tag operations

## [0.3.5] - 2024-12-24

### Changed

- **DOCX default font** - Set Times New Roman as default font for DOCX exports

## [0.3.4] - 2024-12-24

### Added

- **Local Mermaid bundling** - Uses local Mermaid.js when available, fallback to CDN
- **Better CSP support** - Added 'unsafe-eval' for Mermaid compatibility

## [0.3.3] - 2024-12-24

### Fixed

- **DOCX export "Invalid array length"** - Fixed paragraph parsing that was incorrectly merging content blocks

## [0.3.2] - 2024-12-24

### Fixed

- **Theme-aware preview** - Preview now correctly uses VS Code's dark/light theme colors
- **CSP for CDN scripts** - Fixed Content Security Policy to allow Mermaid/KaTeX rendering

## [0.3.1] - 2024-12-24

### Fixed

- **Fixed DOCX export hanging** - Resolved infinite loop bug in inline markdown processing

## [0.3.0] - 2024-12-24

### 🎉 New Feature - Custom Preview with Mermaid Support!

#### Added

- **Custom WebView Preview** - Built-in preview panel that supports Mermaid, KaTeX, PlantUML, and emoji
- **Live preview updates** - Preview automatically refreshes when editing Markdown files
- **Fixed Mermaid rendering in PDF/PNG export** - Diagrams now properly render instead of showing raw code

## [0.1.0] - 2024-12-18

### 🚀 Major Update - No External Dependencies Required!

#### Changed

- **Removed Pandoc dependency** - No longer requires installing Pandoc or wkhtmltopdf
- **Built-in PDF generation** - Uses puppeteer-core with system Chrome/Chromium
- **Built-in DOCX generation** - Uses pure JavaScript docx library
- Simplified configuration - removed Pandoc-specific settings

#### Added

- New `pdfPageFormat` setting (A4, Letter, Legal, A3, A5)
- New `pdfMargin` setting for PDF margins
- Beautiful PDF styling with proper typography
- DOCX export with Word-compatible formatting

#### Removed

- `pandocPath` setting (no longer needed)
- `pdfEngine` setting (no longer needed)
- `referenceDocx` setting (will be re-added in future version)

## [0.0.2] - 2024-12-18

### Fixed

- Removed sensitive information from package

## [0.0.1] - 2024-12-18

### Added

- Initial release
- Markdown preview functionality
- Export to PDF using Pandoc
- Export to DOCX using Pandoc
- Configurable Pandoc path and PDF engine
- Context menu integration
- Editor title bar buttons
