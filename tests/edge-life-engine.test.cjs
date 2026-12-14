'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),life=require('../public/edge-life-engine');
const now=Date.parse('2026-12-14T02:30:00Z');
const row=(id,desk,start,end=start)=>({id,url:'https://example.com/'+id,editorial:{interestFeatures:{desk,type:'experience'},contextFeatures:{country:'MX',cities:['cdmx'],startsOn:start,endsOn:end}}});
const concert=row('concert','culture','2027-04-25');concert.editorial.anticipationFeatures={kind:'event',timezone:'America/Mexico_City',accessKind:'presale',opensOn:'2026-12-14',closesOn:'2026-12-14',milestoneOn:'2027-04-25'};
test('local presale and past event',()=>{assert.equal(life.lifecycle(concert,now).key,'before_access');assert.equal(life.lifecycle(concert,Date.parse('2026-12-14T20:00:00Z')).key,'access');assert.equal(life.lifecycle(row('old','culture','2026-12-01'),now).key,'past')});
test('skip, dedup and expired pass',()=>{assert.equal(life.rankMix([concert,concert,row('today','sports','2026-12-13')],{now,skipped:['concert']}).length,1);assert.equal(life.activeDecisions([{decision:'pass',at:'2026-12-11T00:00:00Z'},{decision:'like',at:'2026-12-11T00:00:00Z'}],now).length,1)});
test('connections require verified city and dates',()=>{assert.equal(life.related(concert,[row('meal','food','2027-04-25'),row('later','food','2027-05-25')],{now}).length,1);assert.ok(life.planning(concert,{city:'puebla',now}).some(x=>x.label==='Alojamiento'));assert.ok(!life.planning(concert,{city:'cdmx',now}).some(x=>x.label==='Alojamiento'))});
test('photo rights',()=>{assert.equal(life.sourceImage({image:'https://example.com/real.jpg',imageAttribution:'Provider'}),null);assert.ok(life.sourceImage({image:'https://example.com/real.jpg',imageAttribution:'Provider',imageRights:'authorized'}))});
