import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('a corrupt inventory file fails closed and remains unchanged',()=>{
 const root=mkdtempSync(path.join(tmpdir(),'inventory-corrupt-'));
 mkdirSync(path.join(root,'data'));
 const file=path.join(root,'data','inventory-database.json');
 writeFileSync(file,'invalid database');
 const entry=path.resolve('server/storage.ts');
 // Tests run from a disposable cwd; resolve source relative to this test module.
 const source=fileURLToPath(new URL('../../server/storage.ts',import.meta.url));
 const tsx=new URL('../../node_modules/tsx/dist/cli.mjs',import.meta.url);
 const script=`import {InventoryRepository} from ${JSON.stringify(source)}; try { InventoryRepository.getFullData(); process.exit(1); } catch { process.exit(0); }`;
 const result=spawnSync(process.execPath,[fileURLToPath(tsx),'--eval',script],{cwd:root,env:{...process.env,NODE_ENV:'test'},encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 assert.equal(readFileSync(file,'utf8'),'invalid database');
});
