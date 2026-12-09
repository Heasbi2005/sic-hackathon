/**
 * The readiness surface: an operator must be able to ask the server whether it can
 * read a photo, and get an answer that names what is missing.
 *
 * The defect this pins: the client used to offer a camera only when the PAID vision
 * provider was configured, so a deployment with a working local OCR engine still told
 * users the camera was unavailable.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { describeOcrEngines } from '../../server/intake/ocrEngine';

const broken = { loadModule: async () => { throw new Error('Cannot find module tesseract.js'); } };
const working = {
  loadModule: async () => ({
    version: '5.0.0',
    createWorker: async () => ({ recognize: async () => ({ data: { text: 'فاتورة', words: [] } }), terminate: async () => {} }),
  }),
};

describe('readiness', () => {
  test('no engine installed and no URL: the server says so, with the reason', async () => {
    const report = await describeOcrEngines({ INTAKE_OCR_ENGINE: 'local' } as NodeJS.ProcessEnv, broken);
    assert.equal(report.anyAvailable, false);
    assert.equal(report.engines.length, 1);
    assert.equal(report.engines[0].reason, 'tesseract_js_not_installed');
  });

  test('an installed local engine is reported available', async () => {
    const report = await describeOcrEngines({ INTAKE_OCR_ENGINE: 'local' } as NodeJS.ProcessEnv, working);
    assert.equal(report.anyAvailable, true);
    assert.equal(report.engines[0].available, true);
    assert.equal(report.engines[0].reason, null);
  });

  test('a configured URL is available even when the local module is missing', async () => {
    const report = await describeOcrEngines(
      { INTAKE_OCR_ENGINE: 'auto', INTAKE_OCR_URL: 'https://ocr.example/run' } as NodeJS.ProcessEnv,
      broken,
    );
    assert.equal(report.anyAvailable, true);
    const remote = report.engines.find(engine => engine.name === 'primary-ocr')!;
    assert.equal(remote.kind, 'http');
    assert.equal(remote.available, true);
  });

  test('a probe never throws, even if an engine misbehaves', async () => {
    const report = await describeOcrEngines(
      { INTAKE_OCR_ENGINE: 'local' } as NodeJS.ProcessEnv,
      { loadModule: async () => { throw Object.assign(new Error('boom'), { code: 'EACCES' }); } },
    );
    assert.equal(report.anyAvailable, false);
    assert.ok(report.engines[0].reason);
  });

  test('the reported languages are the ones the engine was configured with', async () => {
    const report = await describeOcrEngines(
      { INTAKE_OCR_ENGINE: 'local', INTAKE_OCR_LANG: 'ara+eng' } as NodeJS.ProcessEnv,
      working,
    );
    assert.deepEqual(report.engines[0].languages, ['ar', 'en']);
  });
});
