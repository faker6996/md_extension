import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { logLine } from '../logging';
import { buildPdfViewerHtml } from './template';

const FILE_CHANGE_DEBOUNCE_MS = 300;
const FILE_STABILITY_RETRY_DELAY_MS = 200;
const FILE_STABILITY_MAX_ATTEMPTS = 4;

function normalizeUriKey(uri: vscode.Uri): string {
  const raw = uri.toString(true);
  if (process.platform === 'win32' || process.platform === 'darwin') {
    return raw.toLowerCase();
  }
  return raw;
}

function isSameResource(left: vscode.Uri, right: vscode.Uri): boolean {
  return normalizeUriKey(left) === normalizeUriKey(right);
}

function getParentUri(uri: vscode.Uri): vscode.Uri {
  return uri.with({
    path: path.posix.dirname(uri.path),
    query: '',
    fragment: '',
  });
}

function ensureTrailingSlash(uri: vscode.Uri): string {
  const value = uri.toString();
  return value.endsWith('/') ? value : `${value}/`;
}

function hasGlobMetaCharacters(fileName: string): boolean {
  return /[*?[\]{}!]/.test(fileName);
}

function isAllowedExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

async function waitForFileReady(uri: vscode.Uri): Promise<'ready' | 'missing'> {
  for (let attempt = 0; attempt < FILE_STABILITY_MAX_ATTEMPTS; attempt++) {
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > 0) {
        return 'ready';
      }
    } catch {
      // File may be temporarily absent during an atomic rename/overwrite.
    }

    if (attempt < FILE_STABILITY_MAX_ATTEMPTS - 1) {
      await new Promise((resolve) => setTimeout(resolve, FILE_STABILITY_RETRY_DELAY_MS));
    }
  }

  return 'missing';
}

class PdfCustomDocument implements vscode.CustomDocument {
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  private readonly watcher: vscode.FileSystemWatcher;
  private changeTimer: ReturnType<typeof setTimeout> | undefined;

  public readonly onDidChange = this.changeEmitter.event;

  constructor(public readonly uri: vscode.Uri) {
    const parentUri = getParentUri(uri);
    const fileName = path.posix.basename(uri.path);
    const watchPattern =
      fileName && !hasGlobMetaCharacters(fileName) ? fileName : '*';

    this.watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(parentUri, watchPattern)
    );

    this.watcher.onDidChange((changedUri) => this.handleFileSystemEvent(changedUri));
    this.watcher.onDidCreate((changedUri) => this.handleFileSystemEvent(changedUri));
    this.watcher.onDidDelete((changedUri) => this.handleFileSystemEvent(changedUri));
  }

  private handleFileSystemEvent(changedUri: vscode.Uri): void {
    if (!isSameResource(changedUri, this.uri)) {
      return;
    }

    if (this.changeTimer) {
      clearTimeout(this.changeTimer);
    }

    this.changeTimer = setTimeout(() => {
      this.changeTimer = undefined;
      this.changeEmitter.fire();
    }, FILE_CHANGE_DEBOUNCE_MS);
  }

  public dispose(): void {
    if (this.changeTimer) {
      clearTimeout(this.changeTimer);
      this.changeTimer = undefined;
    }
    this.watcher.dispose();
    this.changeEmitter.dispose();
  }
}

export class PdfViewerProvider implements vscode.CustomReadonlyEditorProvider<PdfCustomDocument> {
  public static readonly viewType = 'mdxExporter.pdfViewer';

  constructor(private readonly extensionUri: vscode.Uri) {}

  public static register(context: vscode.ExtensionContext): vscode.Disposable {
    const provider = new PdfViewerProvider(context.extensionUri);
    return vscode.window.registerCustomEditorProvider(PdfViewerProvider.viewType, provider, {
      webviewOptions: {
        retainContextWhenHidden: true,
      },
      supportsMultipleEditorsPerDocument: true,
    });
  }

  public openCustomDocument(uri: vscode.Uri): PdfCustomDocument {
    return new PdfCustomDocument(uri);
  }

  public resolveCustomEditor(document: PdfCustomDocument, webviewPanel: vscode.WebviewPanel): void {
    const pdfJsRoot = vscode.Uri.joinPath(this.extensionUri, 'out', 'pdfjs');
    const documentParent = getParentUri(document.uri);

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [pdfJsRoot, documentParent],
    };

    const panelDisposables: vscode.Disposable[] = [];
    let cacheVersion = 0;
    let disposed = false;
    let webviewReady = false;

    const getVersionedPdfUri = (): string => {
      cacheVersion += 1;
      const rawPdfUri = webviewPanel.webview.asWebviewUri(document.uri);
      const pdfUri = rawPdfUri.with({
        query: `${rawPdfUri.query ? `${rawPdfUri.query}&` : ''}mdxVersion=${cacheVersion}`,
      });
      return pdfUri.toString();
    };

    const renderFullHtml = (): void => {
      if (disposed) {
        return;
      }
      webviewReady = false;
      const nonce = crypto.randomBytes(16).toString('base64');
      const pdfUri = getVersionedPdfUri();
      const pdfJsUri = webviewPanel.webview.asWebviewUri(
        vscode.Uri.joinPath(pdfJsRoot, 'pdf.min.js')
      );
      const pdfWorkerUri = webviewPanel.webview.asWebviewUri(
        vscode.Uri.joinPath(pdfJsRoot, 'pdf.worker.min.js')
      );
      const pdfViewerUri = webviewPanel.webview.asWebviewUri(
        vscode.Uri.joinPath(pdfJsRoot, 'pdf_viewer.min.js')
      );
      const pdfViewerCssUri = webviewPanel.webview.asWebviewUri(
        vscode.Uri.joinPath(pdfJsRoot, 'pdf_viewer.css')
      );
      const pdfImagesUri = webviewPanel.webview.asWebviewUri(
        vscode.Uri.joinPath(pdfJsRoot, 'images')
      );
      const cMapUrl = webviewPanel.webview.asWebviewUri(
        vscode.Uri.joinPath(pdfJsRoot, 'cmaps')
      );
      const standardFontDataUrl = webviewPanel.webview.asWebviewUri(
        vscode.Uri.joinPath(pdfJsRoot, 'standard_fonts')
      );
      const wasmUrl = webviewPanel.webview.asWebviewUri(
        vscode.Uri.joinPath(pdfJsRoot, 'wasm')
      );
      const iccUrl = webviewPanel.webview.asWebviewUri(
        vscode.Uri.joinPath(pdfJsRoot, 'iccs')
      );

      webviewPanel.webview.html = buildPdfViewerHtml({
        fileName: path.posix.basename(document.uri.path),
        pdfUri,
        pdfJsUri: pdfJsUri.toString(),
        pdfWorkerUri: pdfWorkerUri.toString(),
        pdfViewerUri: pdfViewerUri.toString(),
        pdfViewerCssUri: pdfViewerCssUri.toString(),
        pdfImagesUri: ensureTrailingSlash(pdfImagesUri),
        cMapUrl: ensureTrailingSlash(cMapUrl),
        standardFontDataUrl: ensureTrailingSlash(standardFontDataUrl),
        wasmUrl: ensureTrailingSlash(wasmUrl),
        iccUrl: ensureTrailingSlash(iccUrl),
        cspSource: webviewPanel.webview.cspSource,
        nonce,
      });
    };

    const reloadInPlaceOrRender = async (): Promise<void> => {
      const status = await waitForFileReady(document.uri);
      if (disposed) {
        return;
      }

      if (status === 'missing') {
        if (webviewReady) {
          void webviewPanel.webview.postMessage({ type: 'fileDeleted' });
        } else {
          renderFullHtml();
        }
        return;
      }

      if (webviewReady) {
        const nextPdfUri = getVersionedPdfUri();
        void webviewPanel.webview.postMessage({
          type: 'reloadPdf',
          pdfUri: nextPdfUri,
        });
        return;
      }

      renderFullHtml();
    };

    const sendPdfBinaryData = async (requestId: string): Promise<void> => {
      try {
        const bytes = await vscode.workspace.fs.readFile(document.uri);
        if (disposed) {
          return;
        }
        await webviewPanel.webview.postMessage({
          type: 'pdfData',
          requestId,
          data: Buffer.from(bytes).toString('base64'),
        });
      } catch (error) {
        if (disposed) {
          return;
        }
        const message = error instanceof Error ? error.message : String(error);
        logLine(`[pdf-viewer] readFile fallback failed: ${message}`);
        await webviewPanel.webview.postMessage({
          type: 'pdfDataError',
          requestId,
          message,
        });
      }
    };

    renderFullHtml();

    document.onDidChange(
      () => {
        void reloadInPlaceOrRender();
      },
      null,
      panelDisposables
    );

    webviewPanel.webview.onDidReceiveMessage(
      (message: unknown) => {
        if (typeof message !== 'object' || message === null || !('type' in message)) {
          return;
        }

        const payload = message as {
          type?: unknown;
          force?: unknown;
          requestId?: unknown;
          url?: unknown;
        };

        if (payload.type === 'ready') {
          webviewReady = true;
          return;
        }

        if (payload.type === 'reload') {
          if (payload.force === true || !webviewReady) {
            renderFullHtml();
          } else {
            void reloadInPlaceOrRender();
          }
          return;
        }

        if (payload.type === 'requestPdfData' && typeof payload.requestId === 'string') {
          void sendPdfBinaryData(payload.requestId);
          return;
        }

        if (payload.type === 'openExternal' && typeof payload.url === 'string') {
          if (isAllowedExternalUrl(payload.url)) {
            void vscode.env.openExternal(vscode.Uri.parse(payload.url));
          }
          return;
        }

        if (payload.type === 'openInSystem') {
          void vscode.env.openExternal(document.uri);
        }
      },
      null,
      panelDisposables
    );

    webviewPanel.onDidDispose(() => {
      disposed = true;
      for (const disposable of panelDisposables) {
        disposable.dispose();
      }
    }, null);
  }
}

export async function openPdfInViewer(pdfPath: string): Promise<void> {
  const uri = vscode.Uri.file(pdfPath);
  await vscode.commands.executeCommand('vscode.openWith', uri, PdfViewerProvider.viewType);
}
