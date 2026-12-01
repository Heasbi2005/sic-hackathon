import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorkspaceService } from '../../server/workspaceService';
test('a burst of local mutations coalesces into one background sync',async t=>{
 const service=Object.assign(new WorkspaceService(),{config:{spreadsheetId:'qa'},activeToken:'qa',tokenSetAt:Date.now()});
 const calls=t.mock.method(service,'pushLocalDataToSheets',async()=>({success:true}));
 for(let i=0;i<20;i++)service.triggerAsyncSync();
 await (service as any).syncQueue;
 assert.equal(calls.mock.callCount(),1);
});
