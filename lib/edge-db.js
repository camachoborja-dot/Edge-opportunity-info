'use strict';
// This module is server-only. Never place it under public/ or send its configuration to clients.
function config(env=process.env) {
  const url=env.SUPABASE_URL, modern=env.SUPABASE_SECRET_KEY, legacy=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url&&!modern&&!legacy)return null;
  if(!url||!(modern||legacy))throw Error('Incomplete EDGE database configuration');
  if(!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(url))throw Error('Invalid Supabase project URL');
  const key=modern||legacy;
  if(modern&&!modern.startsWith('sb_secret_'))throw Error('Server secret key required');
  if(!modern&&!/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(key))throw Error('Legacy service role JWT required');
  return {base:url.replace(/\/$/,''),key,legacy:!modern};
}
async function rpc(name,body,env=process.env,fetcher=fetch) {
  if(!['edge_ingest_feed','edge_read_feed'].includes(name))throw Error('Unknown EDGE RPC');
  const c=config(env);if(!c)throw Error('EDGE database not configured');
  const headers={apikey:c.key,'Content-Type':'application/json',Accept:'application/json'};
  if(c.legacy)headers.Authorization='Bearer '+c.key;
  const r=await fetcher(c.base+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(6500)});
  if(!r.ok)throw Error('EDGE database RPC failed: HTTP '+r.status);
  return r.json();
}
async function read(env,fetcher){return rpc('edge_read_feed',{},env,fetcher)}
async function ingest(feed,env,fetcher){return rpc('edge_ingest_feed',{p_feed:feed},env,fetcher)}

/* Publishable key intentionally safe for public clients; RLS limits it to
 * the single read-only MVP snapshot. Never add a service-role key here. */
const MVP_URL='https://hzvectusrffyfmnsseir.supabase.co';
const MVP_KEY="sb_publishable_6L4UImrXYUNnY_3fZnEqrQ_I_rSkxhM";
async function readPublicSnapshot(env=process.env,fetcher=fetch){
  const r=await fetcher(MVP_URL+'/rest/v1/edge_mvp_snapshot?select=payload&limit=1',{
    method:'GET',headers:{apikey:MVP_KEY,Accept:'application/json'},
    signal:AbortSignal.timeout(6500)
  });
  if(!r.ok)throw Error('EDGE public snapshot unavailable: HTTP '+r.status);
  const rows=await r.json(), snapshot=rows?.[0]?.payload;
  if(!snapshot||snapshot.storage!=='supabase'||!Array.isArray(snapshot.items)||!Array.isArray(snapshot.statuses))throw Error('Invalid EDGE public snapshot');
  const observed=Date.parse(snapshot.fetchedAt||'');
  const now=Date.now(), today=new Date(now).toISOString().slice(0,10);
  const items=snapshot.items.filter(x=>{
    const life=typeof x.id==='string'&&x.id.startsWith('life-');
    const timed=['PROCUREMENT NOTICE','AUCTION NOTICE'].includes(x.signal);
    if(!life&&!timed)return true;
    const seen=Date.parse(x.serverLastSeen||'');
    if(!Number.isFinite(seen)||seen>now+300000||now-seen>48*60*60*1000)return false;
    if(life&&!x.deadlineDate)return true;
    return typeof x.deadlineDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.deadlineDate)&&x.deadlineDate>today;
  });
  return {...snapshot,items,stale:Boolean(snapshot.stale)||!Number.isFinite(observed)||now-observed>24*60*60*1000};
}
async function readAuctionReference(fetcher=fetch) {
 const r=await fetcher(MVP_URL+'/rest/v1/edge_auction_reference_snapshot?select=payload&limit=1',{
  method:'GET',headers:{apikey:MVP_KEY,Accept:'application/json'},signal:AbortSignal.timeout(6500)
 });
 if(!r.ok)throw Error('Auction reference unavailable: HTTP '+r.status);
 const rows=await r.json(),v=rows?.[0]?.payload;
 if(!v||v.version!=='1.0'||v.currency!=='MXN'||!Number.isInteger(v.rows)||v.rows<1||!Array.isArray(v.groups))throw Error('Invalid auction reference');
 return v;
}
const editorialFields=['title','value','description','url','deadlineDate','signal','source','risk'];
function matchingReview(x,r,now){
 const b=r?.brief,expires=Date.parse(r?.expires_at||''),reviewed=Date.parse(r?.reviewed_at||'');
 return !!(r&&r.opportunity_id===x.id&&Number.isFinite(expires)&&expires>now&&Number.isFinite(reviewed)&&reviewed<=now&&
 r.expected&&editorialFields.every(k=>(x[k]??null)===(r.expected[k]??null))&&
 b?.version==='1.0'&&b.economicEvidence==='not_verified'&&
 ['headline','summary','whyOpportunity','audience','cta','basis'].every(k=>typeof b[k]==='string'&&b[k].trim())&&
 ['advantages','risks','unknowns','steps'].every(k=>Array.isArray(b[k])&&b[k].length>0&&b[k].every(v=>typeof v==='string'&&v.trim())));
}
async function readEditorialFeed(env=process.env,fetcher=fetch){
 const reviews=fetcher(MVP_URL+'/rest/v1/edge_editorial_briefs?select=opportunity_id,reviewed_at,expires_at,expected,brief&limit=500',{method:'GET',headers:{apikey:MVP_KEY,Accept:'application/json'},signal:AbortSignal.timeout(6500)})
 .then(async r=>{if(!r.ok)throw Error('Editorial unavailable');const rows=await r.json();if(!Array.isArray(rows))throw Error('Invalid editorial response');return {ok:true,rows}}).catch(()=>({ok:false,rows:[]}));
 const [snapshot,editorial]=await Promise.all([readPublicSnapshot(env,fetcher),reviews]);
 const map=new Map(editorial.rows.map(r=>[r.opportunity_id,r])),now=Date.now();
 const items=snapshot.items.map(x=>{const r=map.get(x.id);return {...x,editorial:editorial.ok&&matchingReview(x,r,now)?{...r.brief,reviewedAt:r.reviewed_at,expiresAt:r.expires_at}:null}});
 return {...snapshot,items,editorialStatus:editorial.ok?'ok':'unavailable'};
}
module.exports={config,rpc,read,ingest,readPublicSnapshot,readAuctionReference,readEditorialFeed};

