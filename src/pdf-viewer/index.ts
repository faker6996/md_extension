import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { buildPdfViewerHtml } from './template';

const FILE_CHANGE_DEBOUNCE_MS = 300;

function isSameResource(left: vscode.Uri, right: vscode.Uri): boolean {
  return left.toString(true) === right.toString(true);
}

function getParentUri(uri: vscode.Uri): vscode.Uri {
  return uri.with({
    path: path.posix.dirname(uri.path),
    query: '',
    fragment: '',
  });
}

class PdfCustomDocument implements vscode.CustomDocument {
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  private readonly watcher: vscode.FileSystemWatcher;
  private changeTimer: ReturnType<typeof setTimeout> | undefined;

  public readonly onDidChange = this.changeEmitter.event;

  constructor(public readonly uri: vscode.Uri) {
    const parentUri = getParentUri(uri);
    this.watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(parentUri, '*')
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
        retainContextWhenHidden: false,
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

    const render = (): void => {
      cacheVersion += 1;
      const nonce = crypto.randomBytes(16).toString('base64');
      const rawPdfUri = webviewPanel.webview.asWebviewUri(document.uri);
      const pdfUri = rawPdfUri.with({
        query: `${rawPdfUri.query ? `${rawPdfUri.query}&` : ''}mdxVersion=${cacheVersion}`,
      });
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

      webviewPanel.webview.html = buildPdfViewerHtml({
        fileName: path.posix.basename(document.uri.path),
        pdfUri: pdfUri.toString(),
        pdfJsUri: pdfJsUri.toString(),
        pdfWorkerUri: pdfWorkerUri.toString(),
        pdfViewerUri: pdfViewerUri.toString(),
        pdfViewerCssUri: pdfViewerCssUri.toString(),
        pdfImagesUri: `${pdfImagesUri.toString().replace(/\/$/, '')}/`,
        cspSource: webviewPanel.webview.cspSource,
        nonce,
      });
    };

    render();

    document.onDidChange(render, null, panelDisposables);
    webviewPanel.webview.onDidReceiveMessage(
      (message: unknown) => {
        if (
          typeof message === 'object' &&
          message !== null &&
          'type' in message &&
          message.type === 'reload'
        ) {
          render();
        }
      },
      null,
      panelDisposables
    );
    webviewPanel.onDidDispose(() => {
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
