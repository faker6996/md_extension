import { promises as fs } from 'node:fs';
import * as path from 'node:path';

await fs.rm(path.join(process.cwd(), 'out'), { recursive: true, force: true });
