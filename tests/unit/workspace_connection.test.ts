import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WorkspaceService, REQUIRED_SHEETS } from '../../server/workspaceService';
import { InventoryRepository } from '../../server/storage';

const folderNames = ['Database', 'Backups', 'Exports', 'Reports', 'Attachments'];
const config = () => ({
  rootFolderId: 'root', spreadsheetId: 'sheet',
  subfolders: Object.fromEntries(folderNames.map(name => [name, { id: name, name, url: `https://drive.google.com/drive/folders/${name}` }])),
});
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const google = async (input: string | URL | Request, options?: RequestInit) => {
  const url = String(input);
  if (url.includes('/drive/v3/files/')) {
    const id = new URL(url).pathname.split('/').pop();
    return reply({ id, mimeType: 'application/vnd.google-apps.folder', parents: id === 'root' ? [] : ['root'] });
  }
  if (options?.method === 'POST') return reply({});
  return reply({ spreadsheetId: 'sheet', sheets: REQUIRED_SHEETS.map(s => ({ properties: { title: s.name } })) });
};

describe('Workspace connection and folder lifecycle', { concurrency: 1 }, () => {
  test('sync replaces cloud tables in one atomic batch and records failures', async t => {
    t.mock.method(fs, 'writeFileSync', () => {});
    let fail = false;
    const requests = t.mock.method(globalThis, 'fetch', async (input, options) => {
      if (options?.method === 'POST') return fail ? reply({error:{message:'Unavailable'}},503) : reply({});
      return reply({sheets:REQUIRED_SHEETS.map((sheet,i)=>({properties:{title:sheet.name,sheetId:i,gridProperties:{rowCount:1000}}}))});
    });
    const service = Object.assign(new WorkspaceService(), {config:config(),activeToken:'valid',tokenSetAt:Date.now()});
    assert.equal((await service.pushLocalDataToSheets()).success,true);
    const writes = requests.mock.calls.filter(call=>call.arguments[1]?.method==='POST');
    assert.equal(writes.length,1);
    assert.ok(String(writes[0].arguments[0]).endsWith(':batchUpdate'));
    const body=JSON.parse(String(writes[0].arguments[1]?.body));
    assert.equal(body.requests.filter((r:any)=>r.updateCells).length,REQUIRED_SHEETS.length);
    assert.equal(body.requests[0].updateCells.fields,'userEnteredValue');
    fail=true;
    t.mock.method(console,'error',()=>{});
    assert.equal((await service.pushLocalDataToSheets()).success,false);
    assert.ok((await service.getStatus()).lastSyncError);
  });

  test('saved folders without authorization require reconnection', async () => {
    const service = Object.assign(new WorkspaceService(), { config: config() });
    const status = await service.getStatus();
    assert.equal(status.configured, true);
    assert.equal(status.connected, false);
    assert.equal(status.needsReauth, true);
    assert.equal(status.subfolders?.Backups.id, 'Backups');
  });

  test('reconnect reuses folders and persists their IDs without creating duplicates', async t => {
    const writes = t.mock.method(fs, 'writeFileSync', () => {});
    const requests = t.mock.method(globalThis, 'fetch', google);
    const service = Object.assign(new WorkspaceService(), { config: config() });
    for (let i = 0; i < 2; i++) {
      const status = await service.initializeWorkspace('valid-token');
      assert.equal(status.connected, true);
      assert.equal(status.backupsFolderReady, true);
      assert.equal(status.attachmentsFolderReady, true);
    }
    assert.equal(requests.mock.calls.some(call => String(call.arguments[0]).includes('/drive/v3/files?') && call.arguments[1]?.method === 'POST'), false);
    const saved = JSON.parse(String(writes.mock.calls.at(-1)?.arguments[1]));
    assert.equal(saved.subfolders.Backups.id, 'Backups');
    assert.equal(saved.subfolders.Attachments.id, 'Attachments');
    assert.equal(JSON.stringify(saved).includes('valid-token'), false);
    t.mock.method(fs, 'readFileSync', () => JSON.stringify(saved));
    t.mock.method(fs, 'existsSync', () => true);
    const reloaded = await new WorkspaceService().getStatus();
    assert.equal(reloaded.subfolders?.Attachments.id, 'Attachments');
    assert.equal(reloaded.needsReauth, true);
  });

  test('forbidden folder checks fail without creating replacement folders', async t => {
    t.mock.method(fs, 'writeFileSync', () => {});
    const requests = t.mock.method(globalThis, 'fetch', async () => reply({ error: { message: 'Forbidden' } }, 403));
    const service = Object.assign(new WorkspaceService(), { config: config() });
    await assert.rejects(service.initializeWorkspace('token'), /403/);
    assert.equal(requests.mock.callCount(), 1);
  });

  test('connection fails visibly when its configuration cannot be saved', async t => {
    t.mock.method(console, 'error', () => {});
    t.mock.method(fs, 'writeFileSync', () => { throw new Error('disk full'); });
    const service = Object.assign(new WorkspaceService(), { config: config() });
    await assert.rejects(service.initializeWorkspace('token'), /تعذّر حفظ إعدادات/);
  });

  test('revoked authorization reports disconnected', async t => {
    t.mock.method(globalThis, 'fetch', async () => reply({ error: { message: 'Expired' } }, 401));
    const service = Object.assign(new WorkspaceService(), { config: config(), activeToken: 'revoked', tokenSetAt: Date.now() });
    const status = await service.getStatus();
    assert.equal(status.connected, false);
    assert.equal(status.authenticatedWithGoogle, false);
    assert.equal(service.getActiveToken(), null);
  });

  test('refreshing the same token never extends its lifetime', t => {
    t.mock.method(fs, 'writeFileSync', () => {});
    const service = Object.assign(new WorkspaceService(), { config: config(), activeToken: 'old', tokenSetAt: Date.now() - 60 * 60 * 1000 });
    service.setActiveToken('old');
    assert.equal(service.getActiveToken(), null);
    service.setActiveToken('new');
    assert.equal(service.getActiveToken(), 'new');
    service.clearActiveToken();
    assert.equal(service.getActiveToken(), null);
  });

  test('deleted attachments folder is not shown as ready', async t => {
    t.mock.method(globalThis, 'fetch', async (input, options) => String(input).includes('/files/Attachments?') ? reply({}, 404) : google(input, options));
    const service = Object.assign(new WorkspaceService(), { config: config(), activeToken: 'valid', tokenSetAt: Date.now() });
    const status = await service.getStatus();
    assert.equal(status.connected, true);
    assert.equal(status.backupsFolderReady, true);
    assert.equal(status.attachmentsFolderReady, false);
  });

  test('uploads use the persisted attachments folder and server token after reload', async t => {
    const request = t.mock.method(globalThis, 'fetch', async () => reply({ id: 'attachment' }));
    const service = Object.assign(new WorkspaceService(), { config: config(), activeToken: 'valid', tokenSetAt: Date.now() });
    await service.uploadFileToDrive('invoice.txt', 'text/plain', 'test attachment', 'Attachments');
    assert.ok(String(request.mock.calls[0].arguments[1]?.body).includes('"parents":["Attachments"]'));
    assert.equal((request.mock.calls[0].arguments[1]?.headers as Record<string, string>).Authorization, 'Bearer valid');
  });

  test('backup spreadsheet and JSON snapshot both target the saved backup folder', async t => {
    t.mock.method(fs, 'writeFileSync', () => {});
    t.mock.method(InventoryRepository, 'recordAuditLog', () => {});
    const request = t.mock.method(globalThis, 'fetch', async () => reply({ id: 'backup', webViewLink: 'https://drive.google.com/file/d/backup/view' }));
    const service = Object.assign(new WorkspaceService(), { config: config(), activeToken: 'valid', tokenSetAt: Date.now() });
    const result = await service.createDriveBackup();
    assert.equal(result.success, true);
    assert.deepEqual(JSON.parse(String(request.mock.calls[0].arguments[1]?.body)).parents, ['Backups']);
    assert.ok(String(request.mock.calls[1].arguments[1]?.body).includes('"parents":["Backups"]'));
  });
});
