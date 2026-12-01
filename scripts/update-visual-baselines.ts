import * as fs from 'node:fs';
import { disposeSharedExportBrowser } from '../src/converters/pdf-image-converter';
import {
  getVisualRegressionBaselinePath,
  renderVisualRegressionSnapshot,
  visualRegressionBaselineDir,
} from '../src/converters/visual-regression-support';

async function main(): Promise<void> {
  fs.mkdirSync(visualRegressionBaselineDir, { recursive: true });

  try {
    for (const themeMode of ['light', 'dark'] as const) {
      const buffer = await renderVisualRegressionSnapshot(themeMode);
      fs.writeFileSync(getVisualRegressionBaselinePath(themeMode), buffer);
      process.stdout.write(`updated ${themeMode} baseline\n`);
    }
  } finally {
    await disposeSharedExportBrowser();
  }
}

void main();
