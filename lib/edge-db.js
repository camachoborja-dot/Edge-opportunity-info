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
module.exports={config,rpc,read,ingest};
