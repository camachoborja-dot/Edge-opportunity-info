'use strict';
// One read-only snapshot from the public sources; no credentials, no deployments.
// Run: node scripts/audit-live.js
const fs=require('node:fs');
const {performance}=require('node:perf_hooks');
const {feed}=require('../api/feed.js');
const geo=require('../public/edge-geo.js');
const samples=[null,'mx-cdmx','mx-guadalajara','mx-monterrey'];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const report={startedAt:new Date().toISOString(),note:'Snapshot only. Counts are signals, not verified deals or new opportunities per day.',samples:[],distinctIds:0};
const ids=new Set();
const publicOnly=process.env.EDGE_AUDIT_PUBLIC_ONLY!=='false';
if(publicOnly)for(const key of ['BANXICO_TOKEN','EASYBROKER_API_KEY','EDGE_ALLOW_PROPERTY_PUBLICATION','TICKETMASTER_API_KEY','INEGI_TOKEN','INEGI_INDICATOR_ID'])delete process.env[key];
async function main(){
 for(const city of samples){
  const start=performance.now();
  const data=await feed(city);
  const errors=[];
  const found=new Set();
  for(const x of data.items){
   if(x.demo)errors.push('fictional item');if(found.has(x.id))errors.push('duplicate ID');
   found.add(x.id);ids.add(x.id);
   if(city&&x.geo?.scope==='local'&&!x.geo.cityIds.includes(city))errors.push('wrong city');
   if(city&&x.geo?.scope==='unknown')errors.push('unknown coverage in personalized feed');
  }
  const sourceStatus=data.statuses.map(({name,ok,status})=>({name,ok,status}));
  report.samples.push({city:city||'MX-general',label:geo.label(city),latencyMs:Math.round(performance.now()-start),total:data.items.length,counts:data.counts,sources:sourceStatus,errors});
  // Sequential samples; respect providers' limits rather than fan out cities.
  if(city!==samples.at(-1))await delay(6000);
 }
 report.distinctIds=ids.size;report.finishedAt=new Date().toISOString();
 report.allSourcesUnavailable=report.samples.every(s=>!s.sources.some(x=>x.ok));
 console.log(JSON.stringify(report,null,2));
 const table=['## EDGE public-source snapshot','',report.note,'','| City | Total | Local | National | Global | Unknown | Latency (ms) | Sources with results |','|---|---:|---:|---:|---:|---:|---:|---:|',...report.samples.map(s=>'| '+s.label+' | '+s.total+' | '+s.counts.local+' | '+s.counts.national+' | '+s.counts.global+' | '+s.counts.unknown+' | '+s.latencyMs+' | '+s.sources.filter(x=>x.ok).length+' |'),'','Distinct signal IDs across all samples: '+report.distinctIds,'','Source statuses:',...report.samples.flatMap(s=>['','**'+s.label+'**',...s.sources.map(x=>'- '+x.name+': '+x.status)]),'',report.allSourcesUnavailable?'All sources unavailable or returned no eligible signals. Do not interpret this as market demand.':'Only one snapshot; not a daily guarantee.'];
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,table.join('\n')+'\n');
 if(report.samples.some(s=>s.errors.length)||report.allSourcesUnavailable)process.exitCode=1;
}
main().catch(e=>{console.error('Audit failed:',e.message);process.exitCode=1});
