#!/usr/bin/env node
/** Assemble the bundled Arabic/English traineddata into Tesseract.js's shared langPath. */
import { mkdir, copyFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const target = path.resolve(process.cwd(), 'node_modules/.cache/tesseract-data');
await mkdir(target, { recursive: true });
for (const language of ['ara', 'eng']) {
  const pkg = path.dirname(require.resolve(`@tesseract.js-data/${language}`));
  const source = path.join(pkg, '4.0.0', `${language}.traineddata.gz`);
  await copyFile(source, path.join(target, `${language}.traineddata.gz`));
}
console.log(`[ocr-models] prepared ara+eng traineddata in ${target}`);
