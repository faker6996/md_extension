import { build } from 'esbuild';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

async function main() {
  const repoRoot = process.cwd();
  // The extension supports VS Code 1.85, whose embedded Chromium does not
  // implement every API required by the modern PDF.js build. The legacy build
  // includes the necessary polyfills while keeping the same public viewer API.
  const pdfJsRoot = path.join(repoRoot, 'node_modules', 'pdfjs-dist');
  const sourceDir = path.join(pdfJsRoot, 'legacy', 'build');
  const viewerSourceDir = path.join(pdfJsRoot, 'legacy', 'web');
  const viewerAssetDir = path.join(pdfJsRoot, 'web');
  const destDir = path.join(repoRoot, 'out', 'pdfjs');
  const mermaidDestDir = path.join(repoRoot, 'out', 'mermaid');

  await fs.rm(destDir, { recursive: true, force: true });
  await fs.rm(mermaidDestDir, { recursive: true, force: true });

  await build({
    entryPoints: [path.join(sourceDir, 'pdf.min.mjs')],
    outfile: path.join(destDir, 'pdf.min.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'pdfjsLib',
    platform: 'browser',
    sourcemap: false,
    logLevel: 'silent',
  });

  const withResolversBanner =
    'if(typeof Promise.withResolvers!=="function"){Promise.withResolvers=function(){let r,j;const p=new Promise((a,b)=>{r=a;j=b});return{promise:p,resolve:r,reject:j}};}';

  await build({
    entryPoints: [path.join(sourceDir, 'pdf.worker.min.mjs')],
    outfile: path.join(destDir, 'pdf.worker.min.js'),
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    banner: { js: withResolversBanner },
    sourcemap: false,
    logLevel: 'silent',
  });

  await build({
    entryPoints: [path.join(viewerSourceDir, 'pdf_viewer.mjs')],
    outfile: path.join(destDir, 'pdf_viewer.min.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'pdfjsViewer',
    platform: 'browser',
    sourcemap: false,
    logLevel: 'silent',
  });

  await fs.copyFile(
    path.join(viewerAssetDir, 'pdf_viewer.css'),
    path.join(destDir, 'pdf_viewer.css')
  );
  await fs.cp(path.join(viewerAssetDir, 'images'), path.join(destDir, 'images'), {
    recursive: true,
  });
  await fs.cp(path.join(pdfJsRoot, 'cmaps'), path.join(destDir, 'cmaps'), {
    recursive: true,
  });
  await fs.cp(path.join(pdfJsRoot, 'standard_fonts'), path.join(destDir, 'standard_fonts'), {
    recursive: true,
  });
  await fs.cp(path.join(pdfJsRoot, 'wasm'), path.join(destDir, 'wasm'), {
    recursive: true,
  });
  await fs.cp(path.join(pdfJsRoot, 'iccs'), path.join(destDir, 'iccs'), {
    recursive: true,
  });

  // Clean up old copied artifacts (from previous versions of this script)
  await fs.rm(path.join(destDir, 'pdf.min.mjs'), { force: true });
  await fs.rm(path.join(destDir, 'pdf.worker.min.mjs'), { force: true });

  await fs.mkdir(mermaidDestDir, { recursive: true });
  await fs.copyFile(
    path.join(repoRoot, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js'),
    path.join(mermaidDestDir, 'mermaid.min.js')
  );

  // Copy KaTeX stylesheet and woff2 fonts so math renders offline in preview and export.
  const katexSrcDir = path.join(repoRoot, 'node_modules', 'katex', 'dist');
  const katexDestDir = path.join(repoRoot, 'out', 'katex');
  const katexFontsDestDir = path.join(katexDestDir, 'fonts');
  await fs.rm(katexDestDir, { recursive: true, force: true });
  await fs.mkdir(katexFontsDestDir, { recursive: true });
  await fs.copyFile(
    path.join(katexSrcDir, 'katex.min.css'),
    path.join(katexDestDir, 'katex.min.css')
  );
  const fontFiles = await fs.readdir(path.join(katexSrcDir, 'fonts'));
  for (const fontFile of fontFiles) {
    if (fontFile.endsWith('.woff2')) {
      await fs.copyFile(
        path.join(katexSrcDir, 'fonts', fontFile),
        path.join(katexFontsDestDir, fontFile)
      );
    }
  }
}

await main();
