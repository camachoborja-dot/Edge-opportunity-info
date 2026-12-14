'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {editorial,day}=require('../lib/editorial.js');
const rows=require('../lib/editorial-opportunities.json');
const geo=require('../public/edge-geo.js');
test('editorial rows have original source, explicit review dates and no fictional examples',()=>{const a=editorial(Date.parse('2026-12-14T01:00:00Z'));assert.equal(a.length,19);assert.equal(new Set(a.map(x=>x.id)).size,a.length);assert.ok(a.every(x=>x.editorial&&!x.demo&&x.source&&x.url.startsWith('https://')&&x.risk&&x.checkedAt&&x.validUntil));assert.equal(day(Date.parse('2026-12-14T01:00:00Z')),'2026-12-13')});
test('expiry, early availability and editorial recheck prevent stale promotions',()=>{assert.equal(editorial(Date.parse('2026-12-12T18:00:00Z')).length,0);assert.ok(!editorial(Date.parse('2026-12-17T18:00:00Z')).some(x=>x.id==='ed-ulta'));assert.equal(editorial(Date.parse('2026-12-21T18:00:00Z')).length,0)});
test('city scoping: no Guadalajara-only deal in CDMX; national trips remain relevant',()=>{const a=geo.rank(editorial(Date.parse('2026-12-13T18:00:00Z')),'mx-cdmx');assert.ok(a.some(x=>x.id==='ed-varo'));assert.ok(a.some(x=>x.id==='ed-villa-arco'));assert.ok(!a.some(x=>x.id==='ed-ua'));assert.ok(a.every(x=>x.geo.scope!=='local'||x.geo.cityIds.includes('mx-cdmx')))});
