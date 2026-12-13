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
  const items=snapshot.items.filter(x=>!['PROCUREMENT NOTICE','AUCTION NOTICE'].includes(x.signal)||(typeof x.deadlineDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.deadlineDate)&&x.deadlineDate>today&&Number.isFinite(Date.parse(x.serverLastSeen))&&now-Date.parse(x.serverLastSeen)<=48*60*60*1000));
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
module.exports={config,rpc,read,ingest,readPublicSnapshot,readAuctionReference};

