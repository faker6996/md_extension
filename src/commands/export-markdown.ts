import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { DocxOptions, ImageOptions, PdfOptions } from '../converters';
import type { RenderContentWidth, RenderThemeMode } from '../converters';
import { htmlToImage, htmlToPdf, markdownToDocx, markdownToHtml } from '../converters';
import { PdfViewerProvider } from '../pdf-viewer';
import { logLine, showLogs } from '../logging';
import {
  checkChromeAvailable,
  ensureFileSavedWithPrompt,
  ExportFormat,
  getActiveMarkdownFile,
  getConfig,
  getDefaultOutputPath,
  isMarkdownFile,
  MdxExporterConfig,
  showChromeInstallInstructions,
  showSaveDialog,
} from './shared';

async function formatDocumentIfPossible(document: vscode.TextDocument): Promise<void> {
  const editorConfig = vscode.workspace.getConfiguration('editor', document.uri);
  const options: vscode.FormattingOptions = {
    tabSize: Number(editorConfig.get<number>('tabSize', 2)),
    insertSpaces: Boolean(editorConfig.get<boolean>('insertSpaces', true)),
  };

  const edits =
    (await vscode.commands.executeCommand<vscode.TextEdit[]>(
      'vscode.executeFormatDocumentProvider',
      document.uri,
      options
    )) ?? [];

  if (!edits.length) {
    return;
  }

  const workspaceEdit = new vscode.WorkspaceEdit();
  workspaceEdit.set(document.uri, edits);
  await vscode.workspace.applyEdit(workspaceEdit);
}

async function prepareDocumentForExport(
  document: vscode.TextDocument,
  config: MdxExporterConfig
): Promise<boolean> {
  if (config.formatBeforeExport) {
    try {
      await formatDocumentIfPossible(document);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logLine(`[format] failed: ${errorMessage}`);
      void vscode.window.showWarningMessage(`Format before export failed: ${errorMessage}`);
    }
  }

  if (config.saveBeforeExport) {
    if (!document.isDirty) {
      return true;
    }
    try {
      return await document.save();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logLine(`[save] failed: ${errorMessage}`);
      void vscode.window.showErrorMessage(`Failed to save before export: ${errorMessage}`);
      return false;
    }
  }

  return await ensureFileSavedWithPrompt(document);
}

function estimateLineWidth(value: string): number {
  const normalized = value.replace(/\t/g, '    ');
  let width = 0;
  for (const ch of normalized) {
    const codePoint = ch.codePointAt(0) ?? 0;
    width += codePoint > 0xff ? 2 : 1;
  }
  return width;
}

function hasWideCodeBlock(content: string, threshold: number): boolean {
  if (threshold <= 0) {
    return false;
  }

  const lines = content.split(/\r?\n/);
  let fence: string | null = null;

  for (const line of lines) {
    const fenceMatch = line.match(/^(```+|~~~+)\s*/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fence) {
        fence = marker;
      } else if (line.startsWith(fence)) {
        fence = null;
      }
      continue;
    }

    if (fence && estimateLineWidth(line) > threshold) {
      return true;
    }
  }

  return false;
}

async function openExportedFile(outputPath: string): Promise<void> {
  const outputUri = vscode.Uri.file(outputPath);
  if (path.extname(outputPath).toLowerCase() === '.pdf') {
    await vscode.commands.executeCommand('vscode.openWith', outputUri, PdfViewerProvider.viewType);
    return;
  }
  await vscode.env.openExternal(outputUri);
}

async function showSuccessMessage(outputPath: string, config: MdxExporterConfig): Promise<void> {
  if (config.openAfterExport) {
    try {
      await openExportedFile(outputPath);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logLine(`[open-export] failed: ${errorMessage}`);
      void vscode.window.showWarningMessage(
        `Export succeeded, but the file could not be opened: ${errorMessage}`
      );
    }
  }

  const buttons = config.openAfterExport
    ? ['Reveal in File Explorer']
    : ['Open File', 'Reveal in File Explorer'];

  const choice = await vscode.window.showInformationMessage(
    `Successfully exported to: ${outputPath}`,
    ...buttons
  );

  if (choice === 'Open File') {
    await openExportedFile(outputPath);
  } else if (choice === 'Reveal in File Explorer') {
    await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(outputPath));
  }
}

async function runExport(
  inputPath: string,
  outputPath: string,
  format: ExportFormat,
  config: MdxExporterConfig
): Promise<void> {
  const content = await fs.promises.readFile(inputPath, 'utf-8');
  const baseDir = path.dirname(inputPath);
  const themeMode = resolveExportThemeMode(config);
  const contentWidth = resolveExportContentWidth(config);

  if (format === 'pdf') {
    const useWidePage =
      config.autoWidePageForCodeBlocks && hasWideCodeBlock(content, config.wideLineThreshold);
    if (useWidePage) {
      logLine(
        `[pdf] wide page enabled (format: ${config.widePageFormat}, margin: ${config.widePageMargin})`
      );
    }
    const html = markdownToHtml(content, baseDir, config.styles, false, {
      allowRawHtml: false,
      renderTarget: 'pdf',
      themeMode,
      contentWidth,
      plantUmlServerUrl: config.plantUmlServerUrl,
      wrapCodeBlocks: !useWidePage,
    });
    const pdfOptions: PdfOptions = {
      format: useWidePage ? config.widePageFormat : config.pdfPageFormat,
      margin: useWidePage ? config.widePageMargin : config.pdfMargin,
      baseDir,
      browserExecutablePath: config.browserExecutablePath,
      displayHeaderFooter: config.displayHeaderFooter,
      headerTemplate: config.headerTemplate,
      footerTemplate: config.footerTemplate,
      customStyles: config.styles,
      landscape: useWidePage,
    };
    logLine(`[pdf] Converting with options: ${JSON.stringify(pdfOptions)}`);
    await htmlToPdf(html, outputPath, pdfOptions);
    return;
  }

  if (format === 'png' || format === 'jpeg') {
    const html = markdownToHtml(content, baseDir, config.styles, false, {
      allowRawHtml: false,
      renderTarget: 'image',
      themeMode,
      contentWidth,
      plantUmlServerUrl: config.plantUmlServerUrl,
    });
    const imageOptions: ImageOptions = {
      baseDir,
      browserExecutablePath: config.browserExecutablePath,
      type: format,
      quality: format === 'jpeg' ? config.jpegQuality : undefined,
      fullPage: true,
      customStyles: config.styles,
    };
    logLine(`[${format}] Converting with options: ${JSON.stringify(imageOptions)}`);
    await htmlToImage(html, outputPath, imageOptions);
    return;
  }

  if (format === 'html') {
    const html = markdownToHtml(content, baseDir, config.styles, false, {
      allowRawHtml: false,
      renderTarget: 'html',
      themeMode,
      contentWidth,
      plantUmlServerUrl: config.plantUmlServerUrl,
      inlineKatexCss: true,
    });
    logLine(`[html] Exporting standalone HTML to ${outputPath}`);
    await fs.promises.writeFile(outputPath, html, 'utf-8');
    return;
  }

  const docxOptions: DocxOptions = {
    baseDir,
    browserExecutablePath: config.browserExecutablePath,
    plantUmlServerUrl: config.plantUmlServerUrl,
  };
  logLine(`[docx] Converting with options: ${JSON.stringify(docxOptions)}`);
  await markdownToDocx(content, outputPath, docxOptions);
}

function resolveExportThemeMode(config: MdxExporterConfig): RenderThemeMode {
  if (config.exportTheme === 'light' || config.exportTheme === 'dark') {
    return config.exportTheme;
  }

  const activeThemeKind = vscode.window.activeColorTheme.kind;
  return activeThemeKind === vscode.ColorThemeKind.Light ? 'light' : 'dark';
}

function resolveExportContentWidth(config: MdxExporterConfig): RenderContentWidth {
  if (config.exportWidthMode === 'fluid' || config.exportWidthMode === 'readable') {
    return config.exportWidthMode;
  }

  return 'fluid';
}

async function exportMarkdown(
  format: ExportFormat,
  resourceUri?: vscode.Uri,
  options?: { skipSaveDialog?: boolean }
): Promise<void> {
  const config = getConfig();
  logLine(`--- Export ${format.toUpperCase()} @ ${new Date().toISOString()} ---`);

  const requiresBrowser = format === 'pdf' || format === 'png' || format === 'jpeg';
  if (requiresBrowser && !checkChromeAvailable(config.browserExecutablePath)) {
    logLine('[chrome] not found');
    await showChromeInstallInstructions(config.browserExecutablePath);
    return;
  }

  let inputUri: vscode.Uri | undefined;

  if (resourceUri && isMarkdownFile(resourceUri)) {
    inputUri = resourceUri;
  } else {
    inputUri = getActiveMarkdownFile();
  }

  if (!inputUri) {
    void vscode.window.showErrorMessage('Please open a Markdown file to export.');
    return;
  }

  const document = await vscode.workspace.openTextDocument(inputUri);
  const prepared = await prepareDocumentForExport(document, config);
  if (!prepared) {
    return;
  }

  const inputPath = inputUri.fsPath;
  const defaultOutputPath = getDefaultOutputPath(inputPath, format, config);

  const skipSaveDialog = options?.skipSaveDialog ?? false;
  let outputPath = defaultOutputPath;

  if (!skipSaveDialog) {
    const outputUri = await showSaveDialog(defaultOutputPath, format);
    if (!outputUri) {
      return;
    }
    outputPath = outputUri.fsPath;
  }

  if (skipSaveDialog && fs.existsSync(outputPath) && !config.quickExportOverwrite) {
    const choice = await vscode.window.showWarningMessage(
      `File already exists: ${outputPath}. Overwrite?`,
      'Overwrite',
      'Cancel'
    );
    if (choice !== 'Overwrite') {
      return;
    }
  }

  try {
    await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logLine(`[mkdir] failed: ${errorMessage}`);
    void vscode.window.showErrorMessage(`Failed to create output directory: ${errorMessage}`);
    return;
  }

  let exportError: unknown;
  let exportFailed = false;
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Exporting to ${format.toUpperCase()}...`,
      cancellable: false,
    },
    async () => {
      try {
        await runExport(inputPath, outputPath, format, config);
      } catch (error) {
        exportFailed = true;
        exportError = error;
      }
    }
  );

  if (exportFailed) {
    const errorMessage = exportError instanceof Error ? exportError.message : String(exportError);
    logLine(`[export] failed: ${errorMessage}`);
    const choice = await vscode.window.showErrorMessage(
      `Export failed: ${errorMessage}`,
      'Open Logs'
    );
    if (choice === 'Open Logs') {
      showLogs();
    }
    return;
  }

  await showSuccessMessage(outputPath, config);
}

const BATCH_IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'out',
  'dist',
  'build',
  '.vscode',
  '.vscode-test',
]);

async function collectMarkdownFilesRecursive(targetPath: string, results: Set<string>): Promise<void> {
  let stats: fs.Stats;
  try {
    stats = await fs.promises.stat(targetPath);
  } catch {
    return;
  }

  if (stats.isFile()) {
    if (isMarkdownFile(vscode.Uri.file(targetPath))) {
      results.add(targetPath);
    }
    return;
  }

  if (!stats.isDirectory()) {
    return;
  }

  const entries = await fs.promises.readdir(targetPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && BATCH_IGNORED_DIRS.has(entry.name)) {
      continue;
    }
    await collectMarkdownFilesRecursive(path.join(targetPath, entry.name), results);
  }
}

async function resolveBatchInputFiles(
  resourceUri?: vscode.Uri,
  selectedUris?: vscode.Uri[]
): Promise<string[]> {
  const candidates = selectedUris && selectedUris.length > 0
    ? selectedUris
    : resourceUri
      ? [resourceUri]
      : vscode.workspace.workspaceFolders?.map((folder) => folder.uri) ?? [];

  const collected = new Set<string>();
  for (const uri of candidates) {
    await collectMarkdownFilesRecursive(uri.fsPath, collected);
  }

  return Array.from(collected).sort((a, b) => a.localeCompare(b));
}

async function batchExportMarkdown(
  format: 'pdf' | 'docx',
  resourceUri?: vscode.Uri,
  selectedUris?: vscode.Uri[]
): Promise<void> {
  const config = getConfig();
  logLine(`--- Batch Export ${format.toUpperCase()} @ ${new Date().toISOString()} ---`);

  if (format === 'pdf' && !checkChromeAvailable(config.browserExecutablePath)) {
    logLine('[chrome] not found');
    await showChromeInstallInstructions(config.browserExecutablePath);
    return;
  }

  const inputFiles = await resolveBatchInputFiles(resourceUri, selectedUris);
  if (inputFiles.length === 0) {
    void vscode.window.showWarningMessage('No Markdown files found to batch export.');
    return;
  }

  let succeeded = 0;
  let failed = 0;
  let cancelled = false;

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Batch exporting to ${format.toUpperCase()}`,
      cancellable: true,
    },
    async (progress, token) => {
      const increment = 100 / inputFiles.length;
      for (let idx = 0; idx < inputFiles.length; idx++) {
        if (token.isCancellationRequested) {
          cancelled = true;
          break;
        }

        const inputPath = inputFiles[idx];
        const fileName = path.basename(inputPath);
        progress.report({
          increment,
          message: `(${idx + 1}/${inputFiles.length}) ${fileName}`,
        });

        try {
          const outputPath = getDefaultOutputPath(inputPath, format, config);
          await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
          await runExport(inputPath, outputPath, format, config);
          succeeded += 1;
        } catch (error) {
          failed += 1;
          const errorMessage = error instanceof Error ? error.message : String(error);
          logLine(`[batch-${format}] failed for ${inputPath}: ${errorMessage}`);
        }
      }
    }
  );

  const suffix = cancelled ? ' (cancelled)' : '';
  if (failed > 0) {
    const choice = await vscode.window.showWarningMessage(
      `Batch export finished${suffix}: ${succeeded} succeeded, ${failed} failed.`,
      'Open Logs'
    );
    if (choice === 'Open Logs') {
      showLogs();
    }
    return;
  }

  void vscode.window.showInformationMessage(
    `Batch export complete${suffix}: ${succeeded} ${format.toUpperCase()} file(s) exported.`
  );
}

export async function exportPdf(resourceUri?: vscode.Uri): Promise<void> {
  await exportMarkdown('pdf', resourceUri);
}

export async function quickExportPdf(resourceUri?: vscode.Uri): Promise<void> {
  await exportMarkdown('pdf', resourceUri, { skipSaveDialog: true });
}

export async function exportDocx(resourceUri?: vscode.Uri): Promise<void> {
  await exportMarkdown('docx', resourceUri);
}

export async function quickExportDocx(resourceUri?: vscode.Uri): Promise<void> {
  await exportMarkdown('docx', resourceUri, { skipSaveDialog: true });
}

export async function exportPng(resourceUri?: vscode.Uri): Promise<void> {
  await exportMarkdown('png', resourceUri);
}

export async function exportJpeg(resourceUri?: vscode.Uri): Promise<void> {
  await exportMarkdown('jpeg', resourceUri);
}

export async function exportHtml(resourceUri?: vscode.Uri): Promise<void> {
  await exportMarkdown('html', resourceUri);
}

export async function batchExportPdf(
  resourceUri?: vscode.Uri,
  selectedUris?: vscode.Uri[]
): Promise<void> {
  await batchExportMarkdown('pdf', resourceUri, selectedUris);
}

export async function batchExportDocx(
  resourceUri?: vscode.Uri,
  selectedUris?: vscode.Uri[]
): Promise<void> {
  await batchExportMarkdown('docx', resourceUri, selectedUris);
}
