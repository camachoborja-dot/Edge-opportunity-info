'use strict';
const {timingSafeEqual}=require('node:crypto');
const db=require('../lib/edge-db');
const {feed}=require('./feed');
function authorized(header,secret) {
  if(typeof secret!=='string'||secret.length<32||typeof header!=='string')return false;
  const a=Buffer.from(header),b=Buffer.from('Bearer '+secret);
  return a.length===b.length&&timingSafeEqual(a,b);
}
module.exports=async function(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'POST only'})}
  if(!authorized(req.headers.authorization,process.env.EDGE_INGEST_SECRET))return res.status(401).json({error:'Unauthorized'});
  try{
    if(!db.config())return res.status(503).json({error:'Database not configured'});
    const snapshot=await feed();
    const result=await db.ingest(snapshot);
    return res.status(200).json({ok:true,run:result,fetchedAt:snapshot.fetchedAt,statuses:snapshot.statuses});
  }catch(e){return res.status(502).json({error:'EDGE ingestion failed'})}
};
module.exports.authorized=authorized;
