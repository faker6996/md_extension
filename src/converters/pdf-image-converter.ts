import * as fs from 'fs';
import * as path from 'path';
import puppeteer, { Browser, Page, PaperFormat } from 'puppeteer-core';
import { findChromePath } from './chrome-path';

export interface PdfOptions {
  format: PaperFormat;
  margin: string;
  baseDir: string;
  browserExecutablePath?: string;
  displayHeaderFooter?: boolean;
  headerTemplate?: string;
  footerTemplate?: string;
  customStyles?: string[];
  landscape?: boolean;
}

export interface ImageOptions {
  baseDir: string;
  browserExecutablePath?: string;
  type: 'png' | 'jpeg';
  quality?: number; // 0-100, jpeg only
  fullPage?: boolean;
  customStyles?: string[];
}

const BROWSER_IDLE_TIMEOUT_MS = 15_000;
const PAGE_CONTENT_TIMEOUT_MS = 15_000;

let sharedBrowserPromise: Promise<Browser> | null = null;
let sharedBrowserPath: string | null = null;
let activeBrowserUsers = 0;
let sharedBrowserIdleTimer: ReturnType<typeof setTimeout> | null = null;
let sharedBrowserSerialCounter = 0;
let currentSharedBrowserSerial: number | null = null;

function resetSharedBrowserState(): void {
  if (sharedBrowserIdleTimer) {
    clearTimeout(sharedBrowserIdleTimer);
    sharedBrowserIdleTimer = null;
  }
  sharedBrowserPromise = null;
  sharedBrowserPath = null;
  activeBrowserUsers = 0;
  currentSharedBrowserSerial = null;
}

function buildLaunchOptions(chromePath: string) {
  const args = ['--disable-gpu'];
  if (process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0) {
    // Chromium refuses to start as root unless its sandbox is disabled. Normal
    // desktop extension hosts keep the browser sandbox enabled.
    args.push('--no-sandbox', '--disable-setuid-sandbox');
  }

  return {
    executablePath: chromePath,
    headless: true as const,
    args,
  };
}

async function getSharedBrowser(chromePath: string): Promise<Browser> {
  if (sharedBrowserIdleTimer) {
    clearTimeout(sharedBrowserIdleTimer);
    sharedBrowserIdleTimer = null;
  }

  if (sharedBrowserPromise && sharedBrowserPath === chromePath) {
    const existingBrowser = await sharedBrowserPromise.catch(() => null);
    if (existingBrowser && existingBrowser.isConnected()) {
      return existingBrowser;
    }
    resetSharedBrowserState();
  }

  if (sharedBrowserPromise && sharedBrowserPath !== chromePath) {
    const previousBrowserPromise = sharedBrowserPromise;
    resetSharedBrowserState();
    const previousBrowser = await previousBrowserPromise.catch(() => null);
    if (previousBrowser && previousBrowser.isConnected()) {
      await previousBrowser.close();
    }
  }

  sharedBrowserPath = chromePath;
  const browserSerial = ++sharedBrowserSerialCounter;
  currentSharedBrowserSerial = browserSerial;
  sharedBrowserPromise = puppeteer
    .launch(buildLaunchOptions(chromePath))
    .then((browser) => {
      browser.once('disconnected', () => {
        if (currentSharedBrowserSerial === browserSerial) {
          resetSharedBrowserState();
        }
      });
      return browser;
    })
    .catch((error: unknown) => {
      if (currentSharedBrowserSerial === browserSerial) {
        resetSharedBrowserState();
      }
      throw error;
    });

  return await sharedBrowserPromise;
}

async function acquireSharedBrowser(chromePath: string): Promise<Browser> {
  const browser = await getSharedBrowser(chromePath);
  activeBrowserUsers += 1;
  return browser;
}

function scheduleSharedBrowserClose(): void {
  if (activeBrowserUsers > 0 || !sharedBrowserPromise) {
    return;
  }

  const browserPromise = sharedBrowserPromise;
  sharedBrowserIdleTimer = setTimeout(() => {
    void browserPromise
      .then(async (browser) => {
        if (sharedBrowserPromise !== browserPromise || activeBrowserUsers > 0) {
          return;
        }

        resetSharedBrowserState();
        if (browser.isConnected()) {
          await browser.close();
        }
      })
      .catch(() => {
        resetSharedBrowserState();
      });
  }, BROWSER_IDLE_TIMEOUT_MS);
}

function releaseSharedBrowser(browser: Browser): void {
  activeBrowserUsers = Math.max(0, activeBrowserUsers - 1);

  if (!browser.isConnected()) {
    resetSharedBrowserState();
    return;
  }

  scheduleSharedBrowserClose();
}

async function createExportPage(
  browserExecutablePath?: string
): Promise<{ browser: Browser; page: Page }> {
  const chromePath = findChromePath(browserExecutablePath);

  if (!chromePath) {
    throw new Error(
      'Chrome/Chromium not found. Please install Google Chrome, Chromium, or Microsoft Edge.'
    );
  }

  const browser = await acquireSharedBrowser(chromePath);

  try {
    const page = await browser.newPage();
    return { browser, page };
  } catch (error) {
    releaseSharedBrowser(browser);
    throw error;
  }
}

async function closeExportPage(browser: Browser, page: Page): Promise<void> {
  try {
    if (!page.isClosed()) {
      await page.close();
    }
  } finally {
    releaseSharedBrowser(browser);
  }
}

export async function withSharedExportPage<T>(
  browserExecutablePath: string | undefined,
  callback: (page: Page) => Promise<T>
): Promise<T> {
  const { browser, page } = await createExportPage(browserExecutablePath);
  try {
    return await callback(page);
  } finally {
    await closeExportPage(browser, page);
  }
}

export async function disposeSharedExportBrowser(): Promise<void> {
  if (sharedBrowserIdleTimer) {
    clearTimeout(sharedBrowserIdleTimer);
    sharedBrowserIdleTimer = null;
  }

  if (!sharedBrowserPromise) {
    resetSharedBrowserState();
    return;
  }

  const browserPromise = sharedBrowserPromise;
  resetSharedBrowserState();
  const browser = await browserPromise.catch(() => null);
  if (browser && browser.isConnected()) {
    await browser.close();
  }
}

export function getSharedExportBrowserState(): {
  hasBrowser: boolean;
  browserSerial: number | null;
  activeUsers: number;
  hasIdleTimer: boolean;
} {
  return {
    hasBrowser: sharedBrowserPromise !== null,
    browserSerial: currentSharedBrowserSerial,
    activeUsers: activeBrowserUsers,
    hasIdleTimer: sharedBrowserIdleTimer !== null,
  };
}

async function setPageContentResilient(page: Page, html: string): Promise<void> {
  try {
    await page.setContent(html, {
      waitUntil: 'networkidle0',
      timeout: PAGE_CONTENT_TIMEOUT_MS,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/timeout/i.test(message)) {
      throw error;
    }
    // If an external image or CDN resource stalls (e.g. offline mode),
    // continue exporting with whatever assets finished loading.
  }
}

async function waitForMermaidRender(page: Page, timeoutMs: number = 10000): Promise<void> {
  try {
    await page.waitForFunction(
      () => {
        const mermaidBlocks = document.querySelectorAll('pre.mermaid, .mermaid');
        if (!mermaidBlocks.length) {
          return true;
        }
        const renderedSvgs = document.querySelectorAll('pre.mermaid svg, .mermaid svg');
        return renderedSvgs.length >= mermaidBlocks.length;
      },
      {
        timeout: timeoutMs,
        polling: 100,
      }
    );
  } catch {
    // Continue export even if mermaid rendering is partial to avoid hanging forever.
  }
}

async function writeOutputAtomically(
  outputPath: string,
  writer: (targetPath: string) => Promise<void>
): Promise<void> {
  const outputDir = path.dirname(outputPath);
  const ext = path.extname(outputPath);
  const baseName = path.basename(outputPath, ext);
  const tempPath = path.join(
    outputDir,
    `.${baseName}.${process.pid}.${Date.now()}.mdx-tmp${ext}`
  );

  try {
    await writer(tempPath);
    try {
      await fs.promises.rename(tempPath, outputPath);
    } catch (renameError) {
      const code = (renameError as NodeJS.ErrnoException).code;
      if (code === 'EXDEV' || code === 'EPERM' || code === 'EBUSY') {
        await fs.promises.copyFile(tempPath, outputPath);
        await fs.promises.unlink(tempPath).catch(() => undefined);
      } else {
        throw renameError;
      }
    }
  } catch (error) {
    await fs.promises.unlink(tempPath).catch(() => undefined);
    throw error;
  }
}

// Convert HTML to PDF using Puppeteer
export async function htmlToPdf(
  html: string,
  outputPath: string,
  options: PdfOptions
): Promise<void> {
  await withSharedExportPage(options.browserExecutablePath, async (page) => {
    await setPageContentResilient(page, html);
    await waitForMermaidRender(page);
    await new Promise((resolve) => setTimeout(resolve, 300));

    let headerTemplate = options.headerTemplate || '';
    let footerTemplate = options.footerTemplate || '';

    const now = new Date();
    const isoDate = now.toISOString().split('T')[0];
    const isoTime = now.toTimeString().split(' ')[0];
    const isoDateTime = `${isoDate} ${isoTime}`;

    headerTemplate = headerTemplate
      .replace(/%%ISO-DATE%%/g, isoDate)
      .replace(/%%ISO-TIME%%/g, isoTime)
      .replace(/%%ISO-DATETIME%%/g, isoDateTime);

    footerTemplate = footerTemplate
      .replace(/%%ISO-DATE%%/g, isoDate)
      .replace(/%%ISO-TIME%%/g, isoTime)
      .replace(/%%ISO-DATETIME%%/g, isoDateTime);

    await writeOutputAtomically(outputPath, async (tempPath) => {
      await page.pdf({
        path: tempPath,
        format: options.format,
        landscape: options.landscape ?? false,
        margin: {
          top: options.displayHeaderFooter ? '25mm' : options.margin,
          right: options.margin,
          bottom: options.displayHeaderFooter ? '20mm' : options.margin,
          left: options.margin,
        },
        printBackground: true,
        outline: true,
        tagged: true,
        displayHeaderFooter: options.displayHeaderFooter ?? false,
        headerTemplate,
        footerTemplate,
      });
    });
  });
}

// Convert HTML to Image (PNG/JPEG) using Puppeteer
export async function htmlToImage(
  html: string,
  outputPath: string,
  options: ImageOptions
): Promise<void> {
  await withSharedExportPage(options.browserExecutablePath, async (page) => {
    await page.setViewport({ width: 1200, height: 800 });
    await setPageContentResilient(page, html);
    await waitForMermaidRender(page);
    await new Promise((resolve) => setTimeout(resolve, 300));

    await writeOutputAtomically(outputPath, async (tempPath) => {
      await page.screenshot({
        path: tempPath,
        type: options.type,
        quality: options.type === 'jpeg' ? (options.quality ?? 90) : undefined,
        fullPage: options.fullPage ?? true,
      });
    });
  });
}
