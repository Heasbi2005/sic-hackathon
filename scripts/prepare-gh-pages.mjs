import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const indexPath = path.join(distDir, 'index.html');
const notFoundPath = path.join(distDir, '404.html');
const noJekyllPath = path.join(distDir, '.nojekyll');

if (fs.existsSync(indexPath)) {
  fs.copyFileSync(indexPath, notFoundPath);
  console.log('[GH-PAGES] Copied index.html -> 404.html for SPA routing');
}

fs.writeFileSync(noJekyllPath, '');
console.log('[GH-PAGES] Created .nojekyll');
