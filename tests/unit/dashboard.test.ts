import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dashboardAnalytics,cairoDay} from '../../src/utils/dashboard';
import {createMockProduct,createMockStockOutInvoice} from '../setup';

test('empty dashboard does not invent sales, value or stock counts',()=>{
 const data=dashboardAnalytics([],[],[],'7days',new Date('2026-11-03T12:00:00Z'));
 assert.equal(data.days.length,7);assert.equal(data.todaySales,0);assert.equal(data.value,0);assert.deepEqual(data.groups,[]);assert.ok(data.days.every(day=>day.sales===0));
});
test('dashboard periods use Cairo dates and confirmed invoice totals exactly once',()=>{
 const now=new Date('2026-11-03T12:00:00Z');
 const confirmed=createMockStockOutInvoice({date:'2026-11-02T23:30:00Z',finalTotal:123.45,status:'confirmed'});
 const pending=createMockStockOutInvoice({date:'2026-11-03T10:00:00Z',finalTotal:900,status:'pending'});
 const result=dashboardAnalytics([], [confirmed,pending],[],'today',now);
 assert.equal(cairoDay(confirmed.date),'2026-11-03');assert.equal(result.todaySales,123.45);assert.equal(result.days[0].sales,123.45);
});
test('dashboard stock alerts keep depleted, low and expired separate',()=>{
 const products=[createMockProduct({quantity:0,costPrice:5}),createMockProduct({quantity:2,costPrice:10,minStockLimit:3,expiryDate:'2026-11-10'}),createMockProduct({quantity:10,costPrice:3,minStockLimit:1,expiryDate:'2026-10-01'})];
 const data=dashboardAnalytics(products,[],[],'month',new Date('2026-11-03T12:00:00Z'));
 assert.equal(data.value,50);assert.equal(data.low,1);assert.equal(data.out,1);assert.equal(data.expiring,1);assert.equal(data.expired,1);assert.equal(data.days.length,3);
});
test('dashboard excludes archived products from stock value and alerts',()=>{
 const archived=createMockProduct({quantity:8,costPrice:25,minStockLimit:10,expiryDate:'2026-11-10',isArchived:true});
 const data=dashboardAnalytics([archived],[],[],'today',new Date('2026-11-03T12:00:00Z'));
 assert.equal(data.value,0);assert.equal(data.low,0);assert.equal(data.out,0);assert.equal(data.expiring,0);assert.equal(data.expired,0);assert.deepEqual(data.groups,[]);
});

