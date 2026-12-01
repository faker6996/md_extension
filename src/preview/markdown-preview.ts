import * as vscode from 'vscode';
import * as path from 'path';
import * as crypto from 'crypto';
import { markdownToHtml } from '../converters';

/**
 * Manages the Markdown Preview WebView panel
 */
export class MarkdownPreviewPanel {
  public static currentPanel: MarkdownPreviewPanel | undefined;
  private static readonly viewType = 'mdxExporter.preview';
  private static readonly updateDebounceMs = 150;

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private document: vscode.TextDocument | undefined;
  private disposables: vscode.Disposable[] = [];
  private updateTimer: ReturnType<typeof setTimeout> | undefined;
  private scrollSyncTimer: ReturnType<typeof setTimeout> | undefined;
  private ignoreEditorScrollUntil = 0;
  private updatePending = false;
  private disposed = false;

  public static createOrShow(
    extensionUri: vscode.Uri,
    document?: vscode.TextDocument
  ): MarkdownPreviewPanel {
    const column = vscode.ViewColumn.Beside;

    // If we already have a panel, show it
    if (MarkdownPreviewPanel.currentPanel) {
      MarkdownPreviewPanel.currentPanel.panel.reveal(column);
      if (document) {
        MarkdownPreviewPanel.currentPanel.update(document);
      }
      return MarkdownPreviewPanel.currentPanel;
    }

    // Otherwise, create a new panel
    const panel = vscode.window.createWebviewPanel(
      MarkdownPreviewPanel.viewType,
      'MDX Preview',
      column,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: MarkdownPreviewPanel.deduplicateUris([
          extensionUri,
          ...MarkdownPreviewPanel.getWorkspaceRootUris(),
          ...(document ? [MarkdownPreviewPanel.getParentResourceUri(document.uri)] : []),
        ]),
      }
    );

    MarkdownPreviewPanel.currentPanel = new MarkdownPreviewPanel(panel, extensionUri, document);
    return MarkdownPreviewPanel.currentPanel;
  }

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    document?: vscode.TextDocument
  ) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.document = document;

    // Set initial content
    this.updateContent();

    // Listen for when the panel is disposed
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    // Update content when the active document changes
    vscode.workspace.onDidChangeTextDocument(
      (e) => {
        if (this.document && e.document.uri.toString() === this.document.uri.toString()) {
          this.scheduleUpdate();
        }
      },
      null,
      this.disposables
    );

    // Update when switching to a different markdown file
    vscode.window.onDidChangeActiveTextEditor(
      (editor) => {
        if (editor && this.isMarkdownFile(editor.document)) {
          this.document = editor.document;
          this.scheduleUpdate(0);
        }
      },
      null,
      this.disposables
    );

    this.panel.onDidChangeViewState(
      (event) => {
        if (event.webviewPanel.visible && this.updatePending) {
          this.scheduleUpdate(0);
        }
      },
      null,
      this.disposables
    );

    vscode.workspace.onDidChangeConfiguration(
      (event) => {
        if (event.affectsConfiguration('mdxExporter')) {
          this.scheduleUpdate(0);
        }
      },
      null,
      this.disposables
    );

    vscode.window.onDidChangeTextEditorVisibleRanges(
      (event) => {
        if (
          !this.document ||
          !this.panel.visible ||
          Date.now() < this.ignoreEditorScrollUntil ||
          event.textEditor.document.uri.toString() !== this.document.uri.toString() ||
          event.visibleRanges.length === 0
        ) {
          return;
        }

        const topLine = event.visibleRanges[0].start.line;
        if (this.scrollSyncTimer) {
          clearTimeout(this.scrollSyncTimer);
        }
        this.scrollSyncTimer = setTimeout(() => {
          this.scrollSyncTimer = undefined;
          if (!this.disposed && this.panel.visible) {
            void this.panel.webview.postMessage({ type: 'scrollToLine', line: topLine });
          }
        }, 50);
      },
      null,
      this.disposables
    );

    this.panel.webview.onDidReceiveMessage(
      (message: unknown) => {
        if (typeof message !== 'object' || message === null || !('type' in message)) {
          return;
        }
        const payload = message as { type?: unknown; line?: unknown; href?: unknown };

        if (payload.type === 'previewScrolled' && typeof payload.line === 'number') {
          this.scrollEditorToLine(payload.line);
          return;
        }

        if (payload.type === 'openLink' && typeof payload.href === 'string') {
          void this.handlePreviewLink(payload.href);
        }
      },
      null,
      this.disposables
    );
  }

  private scrollEditorToLine(line: number): void {
    if (!this.document || !Number.isFinite(line)) {
      return;
    }

    const editor = vscode.window.visibleTextEditors.find(
      (candidate) => candidate.document.uri.toString() === this.document?.uri.toString()
    );
    if (!editor) {
      return;
    }

    const clampedLine = Math.max(0, Math.min(Math.floor(line), Math.max(0, editor.document.lineCount - 1)));
    this.ignoreEditorScrollUntil = Date.now() + 250;
    const targetRange = new vscode.Range(clampedLine, 0, clampedLine, 0);
    editor.revealRange(targetRange, vscode.TextEditorRevealType.AtTop);
  }

  private async handlePreviewLink(href: string): Promise<void> {
    const trimmed = href.trim();
    if (!trimmed) {
      return;
    }

    if (/^(https?:|mailto:)/i.test(trimmed)) {
      try {
        await vscode.env.openExternal(vscode.Uri.parse(trimmed));
      } catch {
        // Ignore invalid external URLs.
      }
      return;
    }

    if (!this.document || this.document.uri.scheme === 'untitled') {
      return;
    }

    const baseDir = path.dirname(this.document.uri.fsPath);
    const [rawPath] = trimmed.split('#');
    const [pathOnly] = rawPath.split('?');
    if (!pathOnly) {
      return;
    }

    let decodedPath = pathOnly;
    try {
      decodedPath = decodeURIComponent(pathOnly);
    } catch {
      // Keep raw path.
    }

    const targetPath = path.isAbsolute(decodedPath)
      ? decodedPath
      : path.resolve(baseDir, decodedPath);
    const targetUri = this.resolveFileSystemResourceUri(targetPath);

    try {
      await vscode.commands.executeCommand('vscode.open', targetUri);
    } catch {
      // Ignore missing or unopenable target paths.
    }
  }

  public update(document: vscode.TextDocument): void {
    this.document = document;
    this.scheduleUpdate(0);
  }

  private static getWorkspaceRootUris(): vscode.Uri[] {
    return (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri);
  }

  private static getParentResourceUri(uri: vscode.Uri): vscode.Uri {
    return uri.with({
      path: path.posix.dirname(uri.path),
      query: '',
      fragment: '',
    });
  }

  private static deduplicateUris(uris: vscode.Uri[]): vscode.Uri[] {
    const seen = new Set<string>();
    const deduplicated: vscode.Uri[] = [];
    for (const uri of uris) {
      const key = uri.toString();
      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(uri);
      }
    }
    return deduplicated;
  }

  private resolveFileSystemResourceUri(filePath: string): vscode.Uri {
    if (!this.document || this.document.uri.scheme === 'file') {
      return vscode.Uri.file(filePath);
    }

    return this.document.uri.with({
      path: filePath.split(path.sep).join(path.posix.sep),
      query: '',
      fragment: '',
    });
  }

  private resolveLocalResourceRoots(baseDir: string, customStyles: string[]): vscode.Uri[] {
    const styleRoots = customStyles.map((stylePath) => {
      const fullPath = path.isAbsolute(stylePath) ? stylePath : path.join(baseDir, stylePath);
      return this.resolveFileSystemResourceUri(path.dirname(fullPath));
    });

    return MarkdownPreviewPanel.deduplicateUris([
      this.extensionUri,
      this.resolveFileSystemResourceUri(baseDir),
      ...MarkdownPreviewPanel.getWorkspaceRootUris(),
      ...styleRoots,
    ]);
  }

  private isMarkdownFile(document: vscode.TextDocument): boolean {
    return (
      document.languageId === 'markdown' ||
      document.fileName.toLowerCase().endsWith('.md') ||
      document.fileName.toLowerCase().endsWith('.markdown')
    );
  }

  private scheduleUpdate(delayMs = MarkdownPreviewPanel.updateDebounceMs): void {
    if (this.disposed) {
      return;
    }

    this.updatePending = true;
    if (this.updateTimer) {
      clearTimeout(this.updateTimer);
      this.updateTimer = undefined;
    }
    if (this.scrollSyncTimer) {
      clearTimeout(this.scrollSyncTimer);
      this.scrollSyncTimer = undefined;
    }
    if (!this.panel.visible) {
      return;
    }

    this.updateTimer = setTimeout(() => {
      this.updateTimer = undefined;
      if (this.disposed || !this.updatePending) {
        return;
      }
      this.updatePending = false;
      this.updateContent();
    }, delayMs);
  }

  private rewriteLocalImageUris(html: string, baseDir: string): string {
    return html.replace(
      /(<img\b[^>]*?\bsrc=)(["'])([^"']+)\2/gi,
      (fullMatch, prefix: string, quote: string, rawSrc: string) => {
        const trimmed = rawSrc.trim();
        if (
          !trimmed ||
          /^(https?:|data:|blob:|vscode-webview:|https:\/\/file\+|#)/i.test(trimmed)
        ) {
          return fullMatch;
        }

        const hashIndex = trimmed.indexOf('#');
        const queryIndex = trimmed.indexOf('?');
        let cutIndex = trimmed.length;
        if (hashIndex !== -1) {
          cutIndex = Math.min(cutIndex, hashIndex);
        }
        if (queryIndex !== -1) {
          cutIndex = Math.min(cutIndex, queryIndex);
        }
        const pathPart = trimmed.slice(0, cutIndex);
        const suffix = trimmed.slice(cutIndex);

        let localPath: string;
        if (/^file:\/\//i.test(pathPart)) {
          try {
            localPath = vscode.Uri.parse(pathPart).fsPath;
          } catch {
            return fullMatch;
          }
        } else {
          let decodedPath = pathPart;
          try {
            decodedPath = decodeURIComponent(pathPart);
          } catch {
            // Keep raw path if URI decoding fails.
          }
          localPath = path.isAbsolute(decodedPath)
            ? decodedPath
            : path.resolve(baseDir, decodedPath);
        }

        const resourceUri = this.resolveFileSystemResourceUri(localPath);
        const webviewUri = this.panel.webview.asWebviewUri(resourceUri).toString();
        return `${prefix}${quote}${webviewUri}${suffix}${quote}`;
      }
    );
  }

  private updateContent(): void {
    if (!this.document) {
      this.panel.webview.html = this.getEmptyHtml();
      return;
    }

    const content = this.document.getText();
    const fallbackBaseDir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
    const baseDir =
      this.document.uri.scheme === 'untitled'
        ? fallbackBaseDir
        : path.dirname(this.document.uri.fsPath);

    // Get custom styles from configuration
    const config = vscode.workspace.getConfiguration('mdxExporter');
    const customStyles: string[] = config.get('styles', []);
    const allowRawHtmlInPreview = config.get<boolean>('allowRawHtmlInPreview', false);
    const allowUnsafeEvalInPreview = config.get<boolean>('allowUnsafeEvalInPreview', false);
    const plantUmlServerUrl = config.get<string>(
      'plantUmlServerUrl',
      'https://www.plantuml.com/plantuml'
    );
    const nonce = crypto.randomBytes(16).toString('base64');
    const unsafeEvalDirective = allowUnsafeEvalInPreview ? " 'unsafe-eval'" : '';
    const mermaidScriptUrl = this.panel.webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'out', 'mermaid', 'mermaid.min.js'))
      .toString();
    const katexCssUrl = this.panel.webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'out', 'katex', 'katex.min.css'))
      .toString();

    this.panel.webview.options = {
      ...this.panel.webview.options,
      localResourceRoots: this.resolveLocalResourceRoots(baseDir, customStyles),
    };

    // Generate HTML using the same function as PDF export
    let html = markdownToHtml(content, baseDir, customStyles, true, {
      allowRawHtml: allowRawHtmlInPreview,
      scriptNonce: nonce,
      styleNonce: nonce,
      plantUmlServerUrl,
      mermaidScriptUrl,
      katexCssUrl,
    });

    html = this.rewriteLocalImageUris(html, baseDir);

    // Use nonce-based CSP for scripts while allowing KaTeX inline span styles.
    const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${this.panel.webview.cspSource} https: http: data:; style-src ${this.panel.webview.cspSource} https://cdn.jsdelivr.net 'unsafe-inline'; script-src ${this.panel.webview.cspSource} https://cdn.jsdelivr.net 'nonce-${nonce}'${unsafeEvalDirective}; font-src ${this.panel.webview.cspSource} https://cdn.jsdelivr.net data:;">`;

    // Insert CSP meta tag after <head>
    html = html.replace('<head>', `<head>\n  ${cspMeta}`);

    // Update webview content
    this.panel.webview.html = html;
    this.panel.title = `Preview: ${path.basename(this.document.fileName)}`;
  }

  private getEmptyHtml(): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>MDX Preview</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      padding: 20px;
      color: #666;
      display: flex;
      justify-content: center;
      align-items: center;
      height: 80vh;
    }
  </style>
</head>
<body>
  <p>Open a Markdown file to see the preview.</p>
</body>
</html>`;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    MarkdownPreviewPanel.currentPanel = undefined;

    if (this.updateTimer) {
      clearTimeout(this.updateTimer);
      this.updateTimer = undefined;
    }
    if (this.scrollSyncTimer) {
      clearTimeout(this.scrollSyncTimer);
      this.scrollSyncTimer = undefined;
    }

    while (this.disposables.length) {
      const disposable = this.disposables.pop();
      if (disposable) {
        disposable.dispose();
      }
    }
  }
}
