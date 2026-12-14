'use strict';
// One standalone preview with real public signals, without secrets or deployment.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
for(const key of ['BANXICO_TOKEN','EASYBROKER_API_KEY','EDGE_ALLOW_PROPERTY_PUBLICATION','TICKETMASTER_API_KEY','INEGI_TOKEN','INEGI_INDICATOR_ID','EDGE_ALLOW_EVENT_IMAGES'])delete process.env[key];
const {feed}=require('../api/feed.js');
const g=require('../public/edge-geo.js');
const cities=[null,'mx-cdmx','mx-guadalajara','mx-monterrey'];
const read=name=>fs.readFileSync(path.join(root,'public',name),'utf8');
const esc=s=>s.replace(/</g,'\\u003c');
async function main(){
 const snapshots=[];
 for(let i=0;i<cities.length;i++){snapshots.push(await feed(cities[i]));if(i<cities.length-1)await new Promise(r=>setTimeout(r,6000))}
 const items=[...new Map(snapshots.flatMap(x=>x.items).filter(x=>!x.demo&&x.source&&/^https?:\/\//.test(x.url||'')).map(x=>[x.id,x])).values()];
 if(!items.length)throw Error('No actual signals captured; no fake snapshot created.');
 const src='<script src="./edge-geo.js"></script><script src="./edge-content.js"></script>';
 let html=read('index.html');
 if(html.split(src).length!==2)throw Error('Missing unique frontend anchor');
 html=html.replace(src,()=>'<script>'+read('edge-geo.js')+'</script><script>'+read('edge-content.js')+'</script><script>const EDGE_SNAPSHOT='+esc(JSON.stringify({items,snapshots}))+';</script>');
 for(const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(m[1]);
 const out=path.join(root,'review-artifact');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'EDGE-Swipe.html'),html);
 fs.writeFileSync(path.join(out,'LEEME.txt'),'Abre EDGE-Swipe.html en un navegador moderno. Desliza verticalmente. Usa Explorar para buscar todas las tarjetas; Solo se incluyen publicaciones de fuentes reales; la selección editorial caduca. Datos capturados, no conexión en vivo. '+items.length+' señales reales únicas, '+g.cities.length+' ciudades admitidas. Sin GPS en la copia offline.\n');
 const summary='## EDGE Swipe · solo datos reales\n\n'+items.length+' unique real public signals. No demo records. Editorial selections expire. No deployment. Captured '+snapshots[0].fetchedAt+'.\n';
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
 console.log(summary);console.log('EDITORIAL_COUNT '+items.filter(x=>x.editorial).length);
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
