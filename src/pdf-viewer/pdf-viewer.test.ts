import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import test from 'node:test';
import puppeteer from 'puppeteer-core';
import { findChromePath } from '../converters/chrome-path';
import { buildPdfViewerHtml, type PdfViewerHtmlOptions } from './template';

const chromePath = findChromePath();
const repoRoot = process.cwd();
const pdfJsOutputDir = path.join(repoRoot, 'out', 'pdfjs');
const fixturePdfPath = path.join(repoRoot, 'test_mermaid.pdf');

function createHtmlOptions(overrides: Partial<PdfViewerHtmlOptions> = {}): PdfViewerHtmlOptions {
  return {
    fileName: 'document.pdf',
    pdfUri: 'https://viewer.test/document.pdf',
    pdfJsUri: 'https://viewer.test/pdf.min.js',
    pdfWorkerUri: 'https://viewer.test/pdf.worker.min.js',
    pdfViewerUri: 'https://viewer.test/pdf_viewer.min.js',
    pdfViewerCssUri: 'https://viewer.test/pdf_viewer.css',
    pdfImagesUri: 'https://viewer.test/images/',
    cMapUrl: 'https://viewer.test/cmaps/',
    standardFontDataUrl: 'https://viewer.test/standard_fonts/',
    wasmUrl: 'https://viewer.test/wasm/',
    iccUrl: 'https://viewer.test/iccs/',
    cspSource: 'https://viewer.test',
    nonce: 'test-nonce',
    ...overrides,
  };
}

void test('PDF viewer HTML applies CSP and safely embeds resource URLs', () => {
  const maliciousUrl = "https://viewer.test/'</script><script>globalThis.injected=true</script>";
  const html = buildPdfViewerHtml(
    createHtmlOptions({
      fileName: '<unsafe>.pdf',
      pdfUri: maliciousUrl,
    })
  );

  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /object-src &#39;none&#39;/);
  assert.match(html, /nonce="test-nonce"/);
  assert.match(html, /&lt;unsafe&gt;\.pdf/);
  assert.doesNotMatch(html, /globalThis\.injected=true<\/script>/);
  assert.match(html, /\\u003c\/script\\u003e/);
  assert.match(html, /class="pdfViewer"/);
  assert.match(html, /aria-label="PDF controls"/);
});

function getContentType(filePath: string): string {
  switch (path.extname(filePath)) {
    case '.js':
      return 'text/javascript; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.gif':
      return 'image/gif';
    case '.pdf':
      return 'application/pdf';
    case '.wasm':
      return 'application/wasm';
    default:
      return 'application/octet-stream';
  }
}

function sendFile(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  filePath: string
): void {
  const content = fs.readFileSync(filePath);
  const rangeHeader = request.headers.range;
  response.setHeader('Accept-Ranges', 'bytes');
  response.setHeader('Content-Type', getContentType(filePath));

  if (rangeHeader) {
    const match = rangeHeader.match(/^bytes=(\d+)-(\d*)$/);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Number(match[2]) : content.length - 1;
      const safeEnd = Math.min(end, content.length - 1);
      const chunk = content.subarray(start, safeEnd + 1);
      response.statusCode = 206;
      response.setHeader('Content-Length', chunk.length);
      response.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${content.length}`);
      response.end(chunk);
      return;
    }
  }

  response.setHeader('Content-Length', content.length);
  response.end(content);
}

function resolveAssetPath(pathname: string): string | null {
  const directRoutes = new Map<string, string>([
    ['/document.pdf', fixturePdfPath],
    ['/pdf.min.js', path.join(pdfJsOutputDir, 'pdf.min.js')],
    ['/pdf.worker.min.js', path.join(pdfJsOutputDir, 'pdf.worker.min.js')],
    ['/pdf_viewer.min.js', path.join(pdfJsOutputDir, 'pdf_viewer.min.js')],
    ['/pdf_viewer.css', path.join(pdfJsOutputDir, 'pdf_viewer.css')],
  ]);
  const directPath = directRoutes.get(pathname);
  if (directPath) {
    return directPath;
  }

  const assetPrefixes = ['images', 'cmaps', 'standard_fonts', 'wasm', 'iccs'];
  for (const prefix of assetPrefixes) {
    const expectedPrefix = `/${prefix}/`;
    if (pathname.startsWith(expectedPrefix)) {
      const fileName = path.basename(pathname);
      const candidate = path.join(pdfJsOutputDir, prefix, fileName);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

void test(
  'PDF viewer renders, navigates, zooms, resizes, reloads in-place, and searches cleanly',
  { skip: !chromePath },
  async () => {
    let viewerHtml = '';
    const server = http.createServer((request, response) => {
      const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (requestUrl.pathname === '/') {
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(viewerHtml);
        return;
      }
      if (requestUrl.pathname === '/favicon.ico') {
        response.writeHead(204);
        response.end();
        return;
      }

      const assetPath = resolveAssetPath(requestUrl.pathname);
      if (assetPath) {
        sendFile(request, response, assetPath);
        return;
      }

      response.writeHead(404);
      response.end('Not found');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const origin = `http://127.0.0.1:${address.port}`;
    viewerHtml = buildPdfViewerHtml(
      createHtmlOptions({
        pdfUri: `${origin}/document.pdf`,
        pdfJsUri: `${origin}/pdf.min.js`,
        pdfWorkerUri: `${origin}/pdf.worker.min.js`,
        pdfViewerUri: `${origin}/pdf_viewer.min.js`,
        pdfViewerCssUri: `${origin}/pdf_viewer.css`,
        pdfImagesUri: `${origin}/images/`,
        cMapUrl: `${origin}/cmaps/`,
        standardFontDataUrl: `${origin}/standard_fonts/`,
        wasmUrl: `${origin}/wasm/`,
        iccUrl: `${origin}/iccs/`,
        cspSource: origin,
      })
    );

    const browser = await puppeteer.launch({
      headless: true,
      executablePath: chromePath ?? undefined,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1200, height: 800 });
      page.on('pageerror', (error: unknown) =>
        pageErrors.push(error instanceof Error ? error.message : String(error))
      );
      page.on('console', (message) => {
        if (message.type() === 'error') {
          consoleErrors.push(message.text());
        }
      });
      await page.evaluateOnNewDocument(() => {
        // VS Code 1.85 embeds an older Chromium without this API. The legacy
        // PDF.js bundle must polyfill it before the viewer is constructed.
        Object.defineProperty(Promise, 'withResolvers', {
          value: undefined,
          writable: true,
          configurable: true,
        });
      });

      await page.goto(origin, { waitUntil: 'load' });
      await page.waitForFunction(
        () => {
          const canvas = document.querySelector<HTMLCanvasElement>('.pdfViewer .page canvas');
          const textLayer = document.querySelector('.pdfViewer .page .textLayer span');
          const loadingElement = document.getElementById('loading');
          return Boolean(canvas && canvas.width > 0 && textLayer && loadingElement?.hidden);
        },
        { timeout: 20_000 }
      );

      assert.equal(await page.$eval('#totalPages', (element) => element.textContent), '4');
      assert.equal(
        await page.evaluate(
          () => typeof (Promise as unknown as { withResolvers?: unknown }).withResolvers
        ),
        'function'
      );

      // Resizing the pane must automatically recalculate page-width zoom.
      const zoomBeforeResize = await page.$eval('#zoomLevel', (element) => element.textContent);
      await page.setViewport({ width: 720, height: 800 });
      await page.waitForFunction(
        (previousZoom) => document.getElementById('zoomLevel')?.textContent !== previousZoom,
        { timeout: 5_000 },
        zoomBeforeResize
      );

      await page.click('#nextBtn');
      await page.waitForFunction(
        () => (document.getElementById('currentPage') as HTMLInputElement).value === '2'
      );

      const zoomBefore = await page.$eval('#zoomLevel', (element) => element.textContent);
      await page.click('#zoomIn');
      await page.waitForFunction(
        (previousZoom) => document.getElementById('zoomLevel')?.textContent !== previousZoom,
        {},
        zoomBefore
      );

      // Fit page, rotate, dark reading mode, and outline sidebar toggle work cleanly.
      const zoomBeforeFitPage = await page.$eval('#zoomLevel', (element) => element.textContent);
      await page.click('#fitPage');
      await page.waitForFunction(
        (previousZoom) => document.getElementById('zoomLevel')?.textContent !== previousZoom,
        { timeout: 5_000 },
        zoomBeforeFitPage
      );
      await page.waitForFunction(
        () => document.querySelectorAll('.pdfViewer .page canvas').length > 0,
        { timeout: 5_000 }
      );
      await page.click('#rotateBtn');
      await page.waitForFunction(
        () => document.querySelectorAll('.pdfViewer .page canvas').length > 0,
        { timeout: 5_000 }
      );
      await page.click('#darkModeBtn');
      assert.equal(
        await page.$eval('#viewerContainer', (el) => el.classList.contains('dark-reading')),
        true
      );
      assert.equal(
        await page.$eval('#darkModeBtn', (el) => el.getAttribute('aria-pressed')),
        'true'
      );
      await page.click('#outlineToggle');
      assert.equal(
        await page.$eval('#outlineSidebar', (el) => (el as HTMLElement).hidden),
        false
      );
      await page.click('#outlineToggle');
      assert.equal(
        await page.$eval('#outlineSidebar', (el) => (el as HTMLElement).hidden),
        true
      );

      // Pressing Enter immediately after typing (before debounce expires) should find results.
      await page.focus('#searchInput');
      await page.keyboard.type('Mermaid');
      await page.keyboard.press('Enter');
      await page.waitForFunction(
        () => {
          const status = document.getElementById('searchInfo')?.textContent ?? '';
          return /^\d+ \/ \d+$/.test(status);
        },
        { timeout: 10_000 }
      );
      await page.waitForSelector('.textLayer .highlight.selected', { timeout: 10_000 });

      // In-place reload via postMessage preserves page number and renders cleanly.
      await page.focus('#searchInput');
      await page.keyboard.press('Escape');
      await page.click('#nextBtn');
      await page.waitForFunction(
        () => (document.getElementById('currentPage') as HTMLInputElement).value === '2'
      );
      await page.evaluate((nextUri) => {
        window.postMessage({ type: 'reloadPdf', pdfUri: nextUri }, '*');
      }, `${origin}/document.pdf?mdxVersion=2`);
      await page.waitForFunction(
        () => {
          const canvas = document.querySelector<HTMLCanvasElement>('.pdfViewer .page canvas');
          const loadingElement = document.getElementById('loading');
          return Boolean(
            canvas &&
              canvas.width > 0 &&
              loadingElement?.hidden &&
              (document.getElementById('currentPage') as HTMLInputElement).value === '2'
          );
        },
        { timeout: 15_000 }
      );

      assert.deepEqual(pageErrors, []);
      assert.deepEqual(consoleErrors, []);
    } finally {
      await browser.close();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  }
);

void test(
  'PDF viewer works across origins even when Web Workers are blocked and falls back to host binary data',
  { skip: !chromePath },
  async () => {
    let viewerHtml = '';
    const pdfBase64 = fs.readFileSync(fixturePdfPath).toString('base64');

    const htmlServer = http.createServer((request, response) => {
      const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (requestUrl.pathname === '/favicon.ico') {
        response.writeHead(204);
        response.end();
        return;
      }
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(viewerHtml);
    });

    const assetServer = http.createServer((request, response) => {
      response.setHeader('Access-Control-Allow-Origin', '*');
      const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (requestUrl.pathname === '/blocked.pdf') {
        response.writeHead(401);
        response.end('Unauthorized');
        return;
      }
      const assetPath = resolveAssetPath(requestUrl.pathname);
      if (assetPath) {
        sendFile(request, response, assetPath);
        return;
      }
      response.writeHead(404);
      response.end('Not found');
    });

    await new Promise<void>((resolve) => htmlServer.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => assetServer.listen(0, '127.0.0.1', resolve));
    const htmlAddress = htmlServer.address();
    const assetAddress = assetServer.address();
    assert.ok(htmlAddress && typeof htmlAddress === 'object');
    assert.ok(assetAddress && typeof assetAddress === 'object');

    const htmlOrigin = `http://127.0.0.1:${htmlAddress.port}`;
    const assetOrigin = `http://127.0.0.1:${assetAddress.port}`;

    viewerHtml = buildPdfViewerHtml(
      createHtmlOptions({
        pdfUri: `${assetOrigin}/blocked.pdf`,
        pdfJsUri: `${assetOrigin}/pdf.min.js`,
        pdfWorkerUri: `${assetOrigin}/pdf.worker.min.js`,
        pdfViewerUri: `${assetOrigin}/pdf_viewer.min.js`,
        pdfViewerCssUri: `${assetOrigin}/pdf_viewer.css`,
        pdfImagesUri: `${assetOrigin}/images/`,
        cMapUrl: `${assetOrigin}/cmaps/`,
        standardFontDataUrl: `${assetOrigin}/standard_fonts/`,
        wasmUrl: `${assetOrigin}/wasm/`,
        iccUrl: `${assetOrigin}/iccs/`,
        cspSource: assetOrigin,
      })
    );

    const browser = await puppeteer.launch({
      headless: true,
      executablePath: chromePath ?? undefined,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const pageErrors: string[] = [];

    try {
      const page = await browser.newPage();
      page.on('pageerror', (error: unknown) =>
        pageErrors.push(error instanceof Error ? error.message : String(error))
      );

      await page.evaluateOnNewDocument(`
        Object.defineProperty(window, 'Worker', {
          value: function () {
            throw new DOMException('Worker blocked', 'SecurityError');
          },
          writable: true,
          configurable: true,
        });
        (() => {
          const encodedPdf = ${JSON.stringify(pdfBase64)};
          let state = {};
          window.acquireVsCodeApi = () => ({
            getState: () => state,
            setState: (next) => {
              state = next;
            },
            postMessage: (msg) => {
              if (msg && msg.type === 'requestPdfData' && msg.requestId) {
                setTimeout(() => {
                  window.postMessage(
                    { type: 'pdfData', requestId: msg.requestId, data: encodedPdf },
                    '*'
                  );
                }, 10);
              }
            },
          });
        })();
      `);

      await page.goto(htmlOrigin, { waitUntil: 'load' });
      await page.waitForFunction(
        () => {
          const canvas = document.querySelector<HTMLCanvasElement>('.pdfViewer .page canvas');
          const loadingElement = document.getElementById('loading');
          const errorPanel = document.getElementById('errorPanel');
          return Boolean(
            canvas && canvas.width > 0 && loadingElement?.hidden && errorPanel?.hidden
          );
        },
        { timeout: 20_000 }
      );

      assert.equal(await page.$eval('#totalPages', (element) => element.textContent), '4');
      assert.deepEqual(pageErrors, []);
    } finally {
      await browser.close();
      await new Promise<void>((resolve, reject) => {
        htmlServer.close((error) => (error ? reject(error) : resolve()));
      });
      await new Promise<void>((resolve, reject) => {
        assetServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
  }
);
