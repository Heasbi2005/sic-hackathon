/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distServer = path.join(__dirname, 'dist', 'server.js');

// 1. In production (after npm run build), run the pre-bundled production server directly
if (fs.existsSync(distServer)) {
  // @ts-ignore: compiled file only exists after build
  await import('./dist/server.js');
} else {
  // 2. In development or when run by plain node, bootstrap server/main.ts with tsx loader
  const { spawn } = await import('node:child_process');
  const targetScript = path.join(__dirname, 'server', 'main.ts');
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', targetScript, ...process.argv.slice(2)],
    {
      stdio: 'inherit',
      env: process.env,
    }
  );

  child.on('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    process.exit(code ?? 0);
  });
}
