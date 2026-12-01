<div align="center">

# 📄 MD & PDF Toolkit

### _Your All-in-One Markdown Powerhouse for VS Code_

A lightweight VS Code extension for previewing, exporting, and converting Markdown files — **no external CLI tools** needed.

[![VS Code](https://img.shields.io/badge/VS%20Code-1.85%2B-007ACC?style=for-the-badge&logo=visual-studio-code&logoColor=white)](https://code.visualstudio.com/)
[![License](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge)](LICENSE)
[![Version](https://vsmarketplacebadges.dev/version-short/bachtv.mdx-exporter-lite.svg?style=for-the-badge&color=8b5cf6&label=Version)](https://marketplace.visualstudio.com/items?itemName=bachtv.mdx-exporter-lite)

**Export to PDF** · **Export to DOCX** · **Export to PNG/JPEG** · **Built-in PDF Viewer** · **Live Preview**

---

</div>

## ✨ Highlights

|     | Feature                 | Description                                                           |
| --- | ----------------------- | --------------------------------------------------------------------- |
| ⚡  | **Zero Setup**          | No Pandoc, no wkhtmltopdf — works right out of the box                |
| 📊  | **Mermaid & PlantUML**  | Bundled offline Mermaid plus configurable/self-hosted PlantUML        |
| ➗  | **Offline KaTeX Math**  | Bundled KaTeX CSS & fonts for `$...$` and `$$...$$` without CDN calls |
| 🔍  | **Built-in PDF Viewer** | Search, copy text, zoom, auto-fit on resize, and seamless auto-reload |
| 🎨  | **Theme & CSS Parity**  | Match active VS Code theme/width or inject custom CSS stylesheets     |
| 🔒  | **Privacy First**       | Zero telemetry, zero data collection — local processing by default    |

---

## 🚀 Quick Start

```
1. Install the extension from VS Code Marketplace
2. Open any .md file
3. Use `Ctrl+K V` / `Cmd+K V` for preview, or `Ctrl+Shift+P` → type "MDX"
4. Done! 🎉
```

---

## 📦 Export Formats & Viewer

<table>
<tr>
<td width="50%" valign="top">

### 📕 PDF & HTML Export

- Preview-matched theme (`matchPreview` / `light` / `dark`) and width modes
- Syntax-highlighted code block cards (`highlight.js`) with auto wide-page landscape mode
- Bundled Mermaid diagrams, offline KaTeX math, GFM task lists, GitHub callouts, and YAML frontmatter stripping
- Native PDF Document Outline (bookmarks), print pagination rules, and manual `<!-- pagebreak -->` support
- Custom headers & footers (`%%ISO-DATE%%`, page numbers) and atomic file writes
- Standalone **Export to HTML** and **Batch Export** (folder or multi-select `.md` → PDF/DOCX)

</td>
<td width="50%" valign="top">

### 📘 DOCX Export

- Semantic Word heading styles (`h1`–`h6`) & HTML alignment (`<div align="...">`)
- Bold, italic, ***bold-italic***, ~~strikethrough~~, inline code, clickable hyperlinks
- Formatted tables, blockquotes, GitHub callouts, nested lists & task lists
- Embedded raster images (PNG/JPEG/GIF/BMP) with aspect-ratio scaling
- Rendered Mermaid & PlantUML diagrams (when Chrome/Edge is available) with round-trip markers
- **Works even without Chrome** (diagrams gracefully fall back to code blocks)

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🖼️ Image Export (PNG / JPEG)

- Full-page screenshot of rendered Markdown
- Configurable JPEG quality (0–100)
- Same render profile, theme, and width engine as PDF & Preview
- Shared browser session reuse for faster consecutive exports

</td>
<td width="50%" valign="top">

### 🔄 DOCX Conversion & PDF Viewer

- **DOCX → PDF** — convert Word docs to PDF
- **DOCX → Markdown** — extract `.md` with GFM tables, lists, strikethrough & diagram blocks
- **Built-in PDF Viewer** — PDF.js with CMap/standard fonts/WASM, collapsible **Outline sidebar**, `Fit width` / `Fit page`, **Rotate 90°**, **Dark reading mode**, system viewer / print shortcut, text selection, password PDFs, and in-place auto-reload

</td>
</tr>
</table>

---

## 🎯 Commands

| Command                         | Description                      | Shortcut                   |
| ------------------------------- | -------------------------------- | -------------------------- |
| `MDX: Open Preview to Side`     | Live Markdown preview panel      | `Ctrl+K V` / `Cmd+K V`     |
| `MDX: Export to PDF`            | Export with save dialog          | —                          |
| `MDX: Quick Export to PDF`      | Export to default path instantly | `Ctrl+Alt+P` / `Cmd+Alt+P` |
| `MDX: Export to DOCX`           | Export as Word document          | —                          |
| `MDX: Quick Export to DOCX`     | Quick export Word doc            | `Ctrl+Alt+D` / `Cmd+Alt+D` |
| `MDX: Export to PNG`            | Export as PNG image              | —                          |
| `MDX: Export to JPEG`           | Export as JPEG image             | —                          |
| `MDX: Export to HTML`           | Export standalone HTML document  | —                          |
| `MDX: Batch Export to PDF`      | Batch export folder/files → PDF  | —                          |
| `MDX: Batch Export to DOCX`     | Batch export folder/files → DOCX | —                          |
| `MDX: Convert DOCX to PDF`      | Convert `.docx` → `.pdf`         | —                          |
| `MDX: Convert DOCX to Markdown` | Convert `.docx` → `.md`          | —                          |

> 💡 **Tip:** The preview shortcut follows the familiar VS Code Markdown convention. The two quick-export shortcuts are bound by default; the rest stay unbound to keep conflicts low and can be customized in **Keyboard Shortcuts**.

---

## ⚙️ Configuration

Configure in VS Code Settings (`Ctrl+,` / `Cmd+,`) under **MDX Exporter Lite** (`mdxExporter.*`).

<details>
<summary><b>🗂️ General & Browser Settings</b></summary>

| Setting                 | Type      | Default | Description                                                                   |
| ----------------------- | --------- | ------- | ----------------------------------------------------------------------------- |
| `outputDirectory`       | `string`  | `""`    | Default output directory (empty = alongside source file)                      |
| `openAfterExport`       | `boolean` | `true`  | Automatically open the exported file after export                             |
| `saveBeforeExport`      | `boolean` | `true`  | Automatically save the Markdown file before export                            |
| `formatBeforeExport`    | `boolean` | `true`  | Automatically format the Markdown file before export                          |
| `quickExportOverwrite`  | `boolean` | `false` | Overwrite existing files without prompting on quick export                    |
| `browserExecutablePath` | `string`  | `""`    | Optional full path to Chrome, Chromium, or Edge executable (empty = auto)     |

</details>

<details>
<summary><b>📄 PDF & Image Export Settings</b></summary>

| Setting                     | Type      | Default        | Description                                                            |
| --------------------------- | --------- | -------------- | ---------------------------------------------------------------------- |
| `pdfPageFormat`             | `string`  | `A4`           | Page format (`A4`, `Letter`, `Legal`, `A3`, `A5`)                      |
| `pdfMargin`                 | `string`  | `20mm`         | Page margin (e.g. `20mm`, `1in`)                                       |
| `displayHeaderFooter`       | `boolean` | `false`        | Show header and footer in PDF                                          |
| `headerTemplate`            | `string`  | `""`           | HTML template for PDF header (`%%ISO-DATE%%`, `%%ISO-TIME%%`, etc.)    |
| `footerTemplate`            | `string`  | _page/total_   | HTML template for PDF footer                                           |
| `autoWidePageForCodeBlocks` | `boolean` | `true`         | Auto switch to wide landscape page for long code lines                 |
| `wideLineThreshold`         | `number`  | `140`          | Line width threshold (min `40`) for wide-page trigger                  |
| `widePageFormat`            | `string`  | `A3`           | Page format in wide mode                                               |
| `widePageMargin`            | `string`  | `10mm`         | Page margin in wide mode                                               |
| `exportTheme`               | `string`  | `matchPreview` | Export theme for PDF/PNG/JPEG (`matchPreview`, `light`, `dark`)        |
| `exportWidthMode`           | `string`  | `matchPreview` | Export content width (`matchPreview`, `fluid`, `readable`)             |
| `jpegQuality`               | `number`  | `90`           | JPEG export quality (`0`–`100`)                                        |

</details>

<details>
<summary><b>🎨 Styling, Diagrams & Preview</b></summary>

| Setting                    | Type      | Default                              | Description                                                                   |
| -------------------------- | --------- | ------------------------------------ | ----------------------------------------------------------------------------- |
| `styles`                   | `array`   | `[]`                                 | List of custom CSS file paths to apply to preview and exports                 |
| `plantUmlServerUrl`        | `string`  | `https://www.plantuml.com/plantuml`  | PlantUML server base URL (point to self-hosted, or `""` to keep source blocks)|
| `allowRawHtmlInPreview`    | `boolean` | `false`                              | Allow raw HTML blocks inside the custom preview                               |
| `allowUnsafeEvalInPreview` | `boolean` | `false`                              | Enable `unsafe-eval` in preview CSP for strict Mermaid compatibility          |

</details>

---

## 📝 Supported Markdown Features

<table>
<tr>
<td width="50%" valign="top">

**Standard Markdown**

- Headings (`h1`–`h6`)
- **Bold**, _italic_, `inline code`
- Code block cards with language labels & copy button in preview
- Tables, blockquotes, lists, horizontal rules
- Links, local & remote images, horizontal badge rows

</td>
<td width="50%" valign="top">

**Extended Features**

- 📊 Bundled Mermaid diagrams (flowchart, sequence, class, Gantt, etc.)
- 🔬 PlantUML diagrams (`@startuml...@enduml`) with self-hosted or offline fallback
- ➗ Offline KaTeX math equations (`$x^2$`, `$$\int f(x)dx$$`)
- 🎨 Syntax highlighting (`highlight.js`) for 35+ languages
- ☑️ GFM task lists (`- [x]`, `- [ ]`) & GitHub callouts (`> [!NOTE]`, `> [!WARNING]`, etc.)
- 📑 Heading anchor links (`#section`), YAML frontmatter stripping, and `<!-- pagebreak -->`
- 🔄 Two-way scroll sync between Markdown Editor and Live Preview
- 😄 Emoji shortcodes (`:smile:` → 😄)
- 🧱 Safe HTML subset (`<details>`, `<summary>`, `<div align="center">`)

</td>
</tr>
</table>

---

## 📋 Requirements

| Export / Feature     | Requires                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| **PDF / PNG / JPEG** | [Google Chrome](https://www.google.com/chrome/), [Chromium](https://www.chromium.org/), or Microsoft Edge |
| **DOCX**             | ✅ Nothing — works immediately! (Chrome/Edge optional for rendering Mermaid/PlantUML into PNG images)     |
| **Preview & PDF View** | ✅ Nothing — Mermaid, KaTeX, and PDF.js are bundled locally!                                            |

> 📌 Most systems already have Chrome or Edge installed. The extension auto-detects installed browsers via settings, environment variables (`PUPPETEER_EXECUTABLE_PATH`, `CHROME_PATH`), standard OS paths, and `PATH`. You can also set `mdxExporter.browserExecutablePath` explicitly.

---

## 🔧 Troubleshooting

<details>
<summary><b>❌ PDF export fails — "Chrome not found"</b></summary>

The extension uses Chrome/Chromium/Edge for PDF and image generation. Install one of:

- [Google Chrome](https://www.google.com/chrome/)
- [Chromium](https://www.chromium.org/)
- Microsoft Edge (pre-installed on Windows 10/11)

If your browser is in a custom location, set `mdxExporter.browserExecutablePath` in VS Code Settings.

</details>

<details>
<summary><b>❌ Images not appearing in export or preview</b></summary>

- Use **relative paths** (e.g. `./images/diagram.png`) for local images in your Markdown
- Ensure image files exist at the specified location
- Check that image file extensions match (case-sensitive on Linux)
- For DOCX exports, Word embeds raster formats (PNG, JPEG, GIF, BMP); SVG badges gracefully fall back to clickable links/text

</details>

<details>
<summary><b>❌ Export takes too long or runs offline</b></summary>

- Mermaid and KaTeX are bundled offline — exports no longer hang waiting on external CDNs
- If you work offline and use PlantUML blocks, set `mdxExporter.plantUmlServerUrl` to your self-hosted server or `""` to keep PlantUML source blocks visible without network calls
- Large documents with many high-resolution images take extra processing time

</details>

<details>
<summary><b>❌ Mermaid diagrams show as raw code</b></summary>

- Make sure you're using fenced code blocks with the `mermaid` language tag
- If using the preview on a strict setup, you can enable `mdxExporter.allowUnsafeEvalInPreview`
- In PDF/PNG/JPEG exports, Mermaid rendering is automatic using the bundled Mermaid script

</details>

---

## 🏗️ Architecture

```
src/
├── extension.ts          # Extension entry point, command & PDF viewer registration
├── logging.ts            # Output channel logging utilities
├── commands/             # Command handlers (export, preview, DOCX conversion, config)
├── converters/           # Core conversion engines
│   ├── chrome-path.ts          # Cross-platform Chrome/Chromium/Edge detection
│   ├── markdown-converter.ts   # Markdown → HTML (markdown-it, KaTeX, Mermaid, sanitize-html)
│   ├── pdf-image-converter.ts  # Shared Puppeteer pool + atomic PDF/PNG/JPEG output
│   ├── docx-converter.ts       # Mammoth DOCX → HTML / Markdown (with diagram round-trip)
│   └── markdown-docx/          # Semantic Markdown → DOCX engine (parser, inline, media, diagram)
├── preview/              # Custom WebView Markdown preview panel
├── pdf-viewer/           # Built-in PDF.js custom editor (ESM worker, CMaps, WASM, in-place reload)
└── types/                # TypeScript ambient module declarations
scripts/
├── copy-pdfjs.mjs        # Bundles PDF.js legacy + assets, Mermaid, and offline KaTeX
├── clean.mjs             # Cleans out/ build directory
└── update-visual-baselines.ts  # Updates visual regression PNG baselines
```

---

## 🔐 Privacy

**This extension does not collect any telemetry or user data.** All Markdown rendering, KaTeX math, Mermaid diagrams, PDF viewing, and file exports run locally on your machine. The only optional network request is remote PlantUML rendering when `@startuml...@enduml` blocks are present, which you can point to a self-hosted server or disable completely by setting `mdxExporter.plantUmlServerUrl` to `""`.

---

## 🤝 Contributing

Contributions are welcome! Feel free to:

1. 🐛 [Report bugs](https://github.com/bachtv/mdx-exporter-lite/issues)
2. 💡 [Request features](https://github.com/bachtv/mdx-exporter-lite/issues)
3. 🔀 [Submit pull requests](https://github.com/bachtv/mdx-exporter-lite/pulls)

---

## 📜 License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

---

## 📌 Changelog

See [CHANGELOG.md](CHANGELOG.md) for the full version history.

---

<div align="center">

Made with ❤️ by [bachtv](https://github.com/bachtv)

</div>
