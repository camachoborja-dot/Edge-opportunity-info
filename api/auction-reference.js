'use strict';
const db=require('../lib/edge-db');
module.exports=async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='GET'){res.setHeader('Allow','GET');res.setHeader('Cache-Control','no-store');return res.status(405).json({error:'GET only'})}
 try{const data=await db.readAuctionReference();res.setHeader('Cache-Control','s-maxage=300, stale-while-revalidate=300');return res.status(200).json(data)}
 catch(e){res.setHeader('Cache-Control','no-store');return res.status(503).json({error:'Referencia histórica no disponible'})}
};
