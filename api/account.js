'use strict';
const {randomBytes,createHash}=require('node:crypto');
const db=require('../lib/edge-db');
const BASE='https://hzvectusrffyfmnsseir.supabase.co';
const KEY="sb_publishable_6L4UImrXYUNnY_3fZnEqrQ_I_rSkxhM";
const CATS=['Business','Trends','Real Estate','Automotive','Auctions','Luxury','Travel','Shopping','Markets','Money','Access','Career','Startups','Global'];
const AT='__Host-edge_at',RT='__Host-edge_rt';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
function cookie(req,name){
 const raw=String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='));
 if(!raw)return '';
 const value=raw.slice(name.length+1);return /^[A-Za-z0-9._~-]{1,3800}$/.test(value)?value:'';
}
function setCookies(res,session){
 const make=(name,value,age)=>name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age;
 if(session&&typeof session.access_token==='string'&&typeof session.refresh_token==='string'&&/^[A-Za-z0-9._~-]{1,3800}$/.test(session.access_token)&&/^[A-Za-z0-9._~-]{1,3800}$/.test(session.refresh_token)){
  res.setHeader('Set-Cookie',[make(AT,session.access_token,Math.max(1,Math.min(3600,Number(session.expires_in)||3600))),make(RT,session.refresh_token,604800)]);
 }else res.setHeader('Set-Cookie',[make(AT,'',0),make(RT,'',0)]);
}
function sameOrigin(req){
 const host=String(req.headers.host||'');
 return /^[a-z0-9.-]+(?::443)?$/i.test(host)&&req.headers.origin==='https://'+host&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin');
}
async function request(path,{method='GET',body,token,prefer,fetcher=fetch}={}){
 const headers={apikey:KEY,Accept:'application/json'};
 if(token)headers.Authorization='Bearer '+token;
 if(body!==undefined)headers['Content-Type']='application/json';
 if(prefer)headers.Prefer=prefer;
 const r=await fetcher(BASE+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(9000)});
 if(!r.ok){if(r.status===401||r.status===403)throw new HttpError(r.status,'Sesión o permiso no válido.');if(r.status===429)throw new HttpError(429,'Demasiadas solicitudes. Intenta más tarde.');if(r.status===409)throw new HttpError(409,'Este registro ya existe.');if(r.status>=500)throw new HttpError(503,'Servicio temporalmente no disponible.');throw new HttpError(400,'No se pudo completar la solicitud. Revisa los datos.');}
 if(r.status===204)return null;const raw=await r.text();return raw?JSON.parse(raw):null;
}
const confirmed=u=>u&&uuid(u.id)&&u.email_confirmed_at&&!u.is_anonymous&&typeof u.email==='string';
async function session(req,res){
 let token=cookie(req,AT),refresh=cookie(req,RT),u;
 if(token){try{u=await request('/auth/v1/user',{token});}catch(e){if(![401,403].includes(e.status))throw e;token='';}}
 if(!confirmed(u)&&refresh){
  try{const s=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:refresh}});token=s.access_token;u=await request('/auth/v1/user',{token});if(confirmed(u))setCookies(res,s);}
  catch(e){if(![400,401,403].includes(e.status))throw e;token='';u=null;}
 }
 if(!confirmed(u)){if(token||refresh||cookie(req,AT))setCookies(res,null);return null;}
 return {token,user:{id:u.id,email:u.email}};
}
const query=(table,params)=>'/rest/v1/'+table+'?'+new URLSearchParams(params).toString();
const own=(user,fields)=>({user_id:'eq.'+user.id,select:fields});
async function membership(s){return request('/rest/v1/rpc/edge_membership_status',{method:'POST',token:s.token,body:{}})}
async function data(s){
 const [prefs,radars,saved,member]=await Promise.all([
 request(query('edge_preferences',own(s.user,'categories,locale,timezone')),{token:s.token}),
 request(query('edge_radars',{...own(s.user,'id,category,query,enabled'),order:'created_at.asc',limit:'100'}),{token:s.token}),
 request(query('edge_saved',{...own(s.user,'opportunity_id'),order:'created_at.desc',limit:'200'}),{token:s.token}),membership(s)]);
 return {user:s.user,preferences:prefs[0]||null,radars:radars.map(r=>({...r,category:r.category||'Todas'})),savedIds:saved.map(x=>x.opportunity_id),membership:member};
}
const signupEnabled=()=>process.env.EDGE_SIGNUP_ENABLED==='true';
const checkCredentials=b=>{
 const email=typeof b.email==='string'?b.email.trim().toLowerCase():'',password=typeof b.password==='string'?b.password:'';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!password||Buffer.byteLength(password,'utf8')>72)throw new HttpError(400,'Correo o contraseña no válidos.');
 return {email,password};
};
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store, max-age=0');res.setHeader('Vary','Cookie, Origin');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'POST only'});}
 if(!sameOrigin(req))return res.status(403).json({error:'Origen no permitido.'});
 if(!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))return res.status(415).json({error:'Formato no admitido.'});
 let b=req.body;
 if(typeof b==='string'){try{b=JSON.parse(b)}catch{return res.status(400).json({error:'Solicitud no válida.'});}}
 if(!b||typeof b!=='object'||Array.isArray(b)||JSON.stringify(b).length>12000)return res.status(400).json({error:'Solicitud no válida.'});
 try{
  const action=b.action;
  if(action==='plans'){
   const plans=await request(query('edge_plans',{select:'id,label,amount_minor,currency,interval_unit,billing_enabled',order:'amount_minor.asc'}));
   return res.status(200).json({plans,billingEnabled:false});
  }
  if(action==='signup'){
   if(!signupEnabled())throw new HttpError(403,'Registro público aún no activado.');
   const cred=checkCredentials(b);if(cred.password.length<12)throw new HttpError(400,'Usa al menos 12 caracteres.');
   if(b.accept!==true)throw new HttpError(400,'Lee y acepta el aviso de privacidad.');
   // PKCE: confirmation link may deliver a code, but we intentionally do not redeem it.
   // The user logs in with their password after email confirmation. No token in the redirect.
   const challenge=createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url');
   const redirect='https://'+req.headers.host+'/account.html';
   await request('/auth/v1/signup?redirect_to='+encodeURIComponent(redirect),{method:'POST',body:{...cred,code_challenge:challenge,code_challenge_method:'s256'}});
   return res.status(200).json({ok:true,message:'Si el registro es posible, revisa tu correo y confirma la dirección. Después inicia sesión.'});
  }
  if(action==='login'){
   const cred=checkCredentials(b);let s;
   try{s=await request('/auth/v1/token?grant_type=password',{method:'POST',body:cred});}catch(e){if([400,401,403].includes(e.status))throw new HttpError(401,'Credenciales no válidas o correo sin confirmar.');throw e;}
   const u=await request('/auth/v1/user',{token:s.access_token});
   if(!confirmed(u))throw new HttpError(401,'Confirma tu correo antes de acceder.');
   setCookies(res,s);
   return res.status(200).json(await data({token:s.access_token,user:{id:u.id,email:u.email}}));
  }
  if(action==='logout'){
   try{const s=await session(req,res);if(s)await request('/auth/v1/logout?scope=local',{method:'POST',token:s.token});}
   catch(e){setCookies(res,null);return res.status(503).json({error:'Sesión local cerrada. No se pudo confirmar la revocación remota.'});}
   setCookies(res,null);return res.status(200).json({ok:true});
  }
  const s=await session(req,res);
  if(action==='state')return res.status(200).json(s?{...await data(s),signupEnabled:signupEnabled()}:{user:null,signupEnabled:signupEnabled()});
  if(!s)throw new HttpError(401,'Inicia sesión.');
  const t=s.token,u=s.user;
  if(action==='premium_archive'){
   const access=await membership(s);
   if(access?.premium!==true)throw new HttpError(403,'El archivo ampliado requiere una membresía vigente.');
   const rows=await request(query('edge_member_archive',{select:'payload',limit:'1'}),{token:t});
   if(!Array.isArray(rows)||!rows[0]?.payload)throw new HttpError(403,'No hay acceso al archivo premium.');
   return res.status(200).json({archive:rows[0].payload});
  }
  if(action==='membership_interest'){
   await request(query('edge_membership_interest',{on_conflict:'user_id'}),{method:'POST',token:t,prefer:'resolution=ignore-duplicates,return=minimal',body:{user_id:u.id}});
  }else if(action==='membership_withdraw'){
   await request(query('edge_membership_interest',{user_id:'eq.'+u.id}),{method:'DELETE',token:t,prefer:'return=minimal'});
  }else if(action==='preferences'){
   if(!Array.isArray(b.categories)||b.categories.length>14||!b.categories.every(x=>CATS.includes(x)))throw new HttpError(400,'Selecciona mercados válidos.');
   const categories=[...new Set(b.categories)];
   if(!categories.length)throw new HttpError(400,'Selecciona al menos un mercado.');
   await request(query('edge_preferences',{on_conflict:'user_id'}),{method:'POST',token:t,prefer:'resolution=merge-duplicates,return=minimal',body:{user_id:u.id,categories,locale:'es-MX',timezone:'America/Mexico_City'}});
  }else if(action==='radar_add'){
   const category=b.category==='Todas'?null:b.category,q=typeof b.query==='string'?b.query.trim():'';
   if((category!==null&&!CATS.includes(category))||q.length>100||(!category&&!q))throw new HttpError(400,'Radar no válido.');
   const existing=await request(query('edge_radars',{...own(u,'id'),limit:'100'}),{token:t});
   if(existing.length>=50)throw new HttpError(400,'Máximo 50 radares durante el MVP.');
   await request('/rest/v1/edge_radars',{method:'POST',token:t,prefer:'return=minimal',body:{user_id:u.id,category,query:q,enabled:true}});
  }else if(action==='radar_remove'){
   if(!uuid(b.id))throw new HttpError(400,'Radar no válido.');
   await request(query('edge_radars',{id:'eq.'+b.id,user_id:'eq.'+u.id}),{method:'DELETE',token:t,prefer:'return=minimal'});
  }else if(action==='save_add'||action==='save_remove'){
   if(typeof b.id!=='string'||!/^(wb-|hn-|lever-|gdelt-)[A-Za-z0-9._-]{1,220}$/.test(b.id))throw new HttpError(400,'Registro no válido.');
   if(action==='save_add'){
    const snapshot=await db.readPublicSnapshot();if(!snapshot.items.some(x=>x.id===b.id))throw new HttpError(400,'El registro ya no aparece en el feed público.');
    await request(query('edge_saved',{on_conflict:'user_id,opportunity_id'}),{method:'POST',token:t,prefer:'resolution=ignore-duplicates,return=minimal',body:{user_id:u.id,opportunity_id:b.id}});
   }else await request(query('edge_saved',{user_id:'eq.'+u.id,opportunity_id:'eq.'+b.id}),{method:'DELETE',token:t,prefer:'return=minimal'});
  }else throw new HttpError(400,'Acción no admitida.');
  return res.status(200).json(await data(s));
 }catch(e){return res.status(e instanceof HttpError?e.status:503).json({error:e instanceof HttpError?e.message:'EDGE Account no está disponible temporalmente.'});}
};
