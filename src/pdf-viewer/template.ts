import { buildPdfViewerScript } from './script';
import { viewerStyles } from './styles';

export interface PdfViewerHtmlOptions {
  fileName: string;
  pdfUri: string;
  pdfJsUri: string;
  pdfWorkerUri: string;
  pdfViewerUri: string;
  pdfViewerCssUri: string;
  pdfImagesUri: string;
  cMapUrl?: string;
  standardFontDataUrl?: string;
  wasmUrl?: string;
  iccUrl?: string;
  cspSource: string;
  nonce: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPdfViewerHtml(options: PdfViewerHtmlOptions): string {
  const scriptContent = buildPdfViewerScript({
    pdfUri: options.pdfUri,
    pdfWorkerUri: options.pdfWorkerUri,
    pdfImagesUri: options.pdfImagesUri,
    cMapUrl: options.cMapUrl ?? '',
    standardFontDataUrl: options.standardFontDataUrl ?? '',
    wasmUrl: options.wasmUrl ?? '',
    iccUrl: options.iccUrl ?? '',
  });
  const title = escapeHtml(options.fileName);
  const nonce = escapeHtml(options.nonce);
  const csp = [
    "default-src 'none'",
    `script-src ${options.cspSource} 'nonce-${options.nonce}' blob: 'wasm-unsafe-eval'`,
    `style-src ${options.cspSource} 'unsafe-inline'`,
    `img-src ${options.cspSource} data: blob:`,
    `font-src ${options.cspSource} data: blob:`,
    `connect-src ${options.cspSource} blob: data:`,
    `worker-src ${options.cspSource} blob:`,
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}">
  <title>${title}</title>
  <script nonce="${nonce}">
    if (typeof Promise.withResolvers !== 'function') {
      Promise.withResolvers = function withResolvers() {
        let resolve;
        let reject;
        const promise = new Promise((res, rej) => {
          resolve = res;
          reject = rej;
        });
        return { promise, resolve, reject };
      };
    }
  </script>
  <script nonce="${nonce}" src="${escapeHtml(options.pdfJsUri)}"></script>
  <script nonce="${nonce}" src="${escapeHtml(options.pdfViewerUri)}"></script>
  <link rel="stylesheet" href="${escapeHtml(options.pdfViewerCssUri)}">
  <style nonce="${nonce}">
${viewerStyles}
  </style>
</head>
<body>
  <header class="toolbar" role="toolbar" aria-label="PDF controls">
    <div class="toolbar-group" aria-label="Document panel">
      <button id="outlineToggle" type="button" disabled aria-expanded="false" aria-controls="outlineSidebar" aria-label="Toggle document outline" title="Toggle outline">☰</button>
    </div>

    <div class="toolbar-group" aria-label="Page navigation">
      <button id="prevBtn" type="button" disabled aria-label="Previous page">←</button>
      <label class="page-info" for="currentPage">
        Page
        <input id="currentPage" type="number" inputmode="numeric" min="1" value="1" disabled>
        <span aria-hidden="true">/</span>
        <span id="totalPages">–</span>
      </label>
      <button id="nextBtn" type="button" disabled aria-label="Next page">→</button>
    </div>

    <div class="toolbar-group" aria-label="Zoom controls">
      <button id="zoomOut" type="button" disabled aria-label="Zoom out">−</button>
      <span class="zoom-info" id="zoomLevel" aria-live="polite">100%</span>
      <button id="zoomIn" type="button" disabled aria-label="Zoom in">+</button>
      <button id="fitWidth" type="button" disabled title="Fit page width">Fit width</button>
      <button id="fitPage" type="button" disabled title="Fit entire page">Fit page</button>
      <button id="rotateBtn" type="button" disabled aria-label="Rotate clockwise" title="Rotate 90° clockwise">⟳</button>
      <button id="darkModeBtn" type="button" aria-pressed="false" aria-label="Toggle dark reading mode" title="Toggle dark reading mode">☾</button>
    </div>

    <div class="search-box" role="search">
      <label class="sr-only" for="searchInput">Search in PDF</label>
      <input type="search" id="searchInput" placeholder="Search in PDF…" autocomplete="off" disabled>
      <button id="searchPrev" type="button" disabled aria-label="Previous search result">↑</button>
      <button id="searchNext" type="button" disabled aria-label="Next search result">↓</button>
      <span class="search-info" id="searchInfo" aria-live="polite"></span>
    </div>

    <div class="toolbar-actions">
      <button id="openSystemBtn" type="button" aria-label="Open in system viewer" title="Open in system viewer / Print">↗</button>
      <button id="reloadBtn" class="reload-button" type="button" aria-label="Reload PDF" title="Reload PDF">↻</button>
    </div>
  </header>

  <div class="viewer-shell">
    <aside class="outline-sidebar" id="outlineSidebar" aria-label="Document outline" hidden>
      <div class="outline-header">Outline</div>
      <div class="outline-tree" id="outlineTree"></div>
    </aside>

    <div class="viewer-stage">
      <div class="viewer-container" id="viewerContainer" tabindex="0" role="document" aria-label="PDF document">
        <div id="viewer" class="pdfViewer"></div>
      </div>

      <div class="loading-overlay" id="loading" role="status" aria-live="polite">
        <span class="spinner" aria-hidden="true"></span>
        <span id="loadingText">Loading PDF…</span>
      </div>

      <section class="message-panel error-panel" id="errorPanel" role="alert" hidden>
        <h1>Unable to open this PDF</h1>
        <p id="errorMessage"></p>
        <button id="retryBtn" type="button">Try again</button>
      </section>

      <section class="message-panel password-panel" id="passwordPanel" aria-labelledby="passwordTitle" hidden>
        <form id="passwordForm">
          <h1 id="passwordTitle">Password required</h1>
          <p id="passwordMessage">Enter the password to open this PDF.</p>
          <label for="passwordInput">Password</label>
          <input id="passwordInput" type="password" autocomplete="current-password">
          <div class="dialog-actions">
            <button id="passwordCancel" type="button">Cancel</button>
            <button type="submit">Open PDF</button>
          </div>
        </form>
      </section>
    </div>
  </div>

  <script nonce="${nonce}">
${scriptContent}
  </script>
</body>
</html>`;
}
