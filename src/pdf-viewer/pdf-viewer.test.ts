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

void test(
  'PDF viewer renders, navigates, zooms, and searches with the compatibility build',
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

      const directRoutes = new Map<string, string>([
        ['/document.pdf', fixturePdfPath],
        ['/pdf.min.js', path.join(pdfJsOutputDir, 'pdf.min.js')],
        ['/pdf.worker.min.js', path.join(pdfJsOutputDir, 'pdf.worker.min.js')],
        ['/pdf_viewer.min.js', path.join(pdfJsOutputDir, 'pdf_viewer.min.js')],
        ['/pdf_viewer.css', path.join(pdfJsOutputDir, 'pdf_viewer.css')],
      ]);
      const directPath = directRoutes.get(requestUrl.pathname);
      if (directPath) {
        sendFile(request, response, directPath);
        return;
      }

      if (requestUrl.pathname.startsWith('/images/')) {
        const imageName = path.basename(requestUrl.pathname);
        const imagePath = path.join(pdfJsOutputDir, 'images', imageName);
        if (fs.existsSync(imagePath)) {
          sendFile(request, response, imagePath);
          return;
        }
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
      page.on('pageerror', (error) => pageErrors.push(error.message));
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
      try {
        await page.waitForFunction(
          () => {
            const canvas = document.querySelector<HTMLCanvasElement>('.pdfViewer .page canvas');
            const textLayer = document.querySelector('.pdfViewer .page .textLayer span');
            const loadingElement = document.getElementById('loading');
            return Boolean(canvas && canvas.width > 0 && textLayer && loadingElement?.hidden);
          },
          { timeout: 20_000 }
        );
      } catch (error) {
        const diagnostics = await page.evaluate(() => ({
          canvasCount: document.querySelectorAll('.pdfViewer .page canvas').length,
          errorMessage: document.getElementById('errorMessage')?.textContent,
          errorVisible: !document.getElementById('errorPanel')?.hidden,
          loadingText: document.getElementById('loadingText')?.textContent,
          loadingVisible: !document.getElementById('loading')?.hidden,
          pageCount: document.querySelectorAll('.pdfViewer .page').length,
          pdfjsAvailable: Boolean(
            (globalThis as typeof globalThis & { pdfjsLib?: unknown }).pdfjsLib
          ),
          textLayerCount: document.querySelectorAll('.pdfViewer .page .textLayer').length,
          viewerAvailable: Boolean(
            (globalThis as typeof globalThis & { pdfjsViewer?: unknown }).pdfjsViewer
          ),
        }));
        assert.fail(
          `Viewer did not finish rendering: ${error instanceof Error ? error.message : String(error)}\n` +
            `Diagnostics: ${JSON.stringify(diagnostics)}\n` +
            `Page errors: ${JSON.stringify(pageErrors)}\n` +
            `Console errors: ${JSON.stringify(consoleErrors)}`
        );
      }

      assert.equal(await page.$eval('#totalPages', (element) => element.textContent), '4');
      assert.equal(
        await page.evaluate(
          () => typeof (Promise as unknown as { withResolvers?: unknown }).withResolvers
        ),
        'function'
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

      await page.type('#searchInput', 'Mermaid');
      await page.waitForFunction(
        () => {
          const status = document.getElementById('searchInfo')?.textContent ?? '';
          return /^\d+ \/ \d+$/.test(status);
        },
        { timeout: 10_000 }
      );
      await page.waitForSelector('.textLayer .highlight.selected', { timeout: 10_000 });

      assert.deepEqual(pageErrors, []);
    } finally {
      await browser.close();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  }
);
