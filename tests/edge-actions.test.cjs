'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),A=require('../public/edge-actions');
const x={"url":"https://www.ticketmaster.com.mx/example/event/1400658B8A66796D","title":"Concierto","source":"Ticketmaster","editorial":{"interestFeatures":{"desk":"culture","type":"experience"},"contextFeatures":{"cities":["cdmx"],"startsOn":"2027-04-25","endsOn":"2027-04-25"}}};
test('direct ticket and destination booking dates for visitor',()=>{const a=A.forItem(x,{city:'monterrey',now:Date.parse('2026-12-14')});assert.equal(a[0].url,x.url);assert.ok(a.some(v=>v.key==='bed'&&v.url.includes('checkin=2027-04-24')&&v.url.includes('checkout=2027-04-26')));assert.ok(a.some(v=>v.key==='plane'&&v.hint.includes('Monterrey')))});
test('local and unknown origin do not imply travel',()=>{for(const city of ['cdmx','any'])assert.ok(!A.forItem(x,{city}).some(v=>['bed','plane'].includes(v.key)))});
test('no non-HTTPS primary link',()=>assert.ok(!A.forItem({...x,url:'javascript:alert(1)'},{city:'cdmx'}).some(v=>v.key==='ticket')));
