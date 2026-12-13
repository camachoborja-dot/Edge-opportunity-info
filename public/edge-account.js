/* EDGE Account browser bridge. All tokens stay in protected server cookies. */
const EdgeAccount=(()=>{
 const categories=[['Business','Negocios'],['Trends','Tendencias'],['Real Estate','Inmuebles'],['Automotive','Automóviles'],['Auctions','Subastas'],['Luxury','Lujo'],['Travel','Viajes'],['Shopping','Compras'],['Markets','Mercados'],['Money','Dinero'],['Access','Acceso'],['Career','Carrera'],['Startups','Startups'],['Global','Global']];
 // Serialize account calls within a tab to avoid concurrent session refresh.
 let chain=Promise.resolve();
 function call(action,body={}){
  const execute=async()=>{
   const r=await fetch('/api/account',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,action})});
   let d;try{d=await r.json()}catch{d={}}
   if(!r.ok){const e=new Error(typeof d.error==='string'?d.error:'No se pudo conectar con EDGE Account.');e.status=r.status;throw e}
   if(!d||typeof d!=='object'||Array.isArray(d))throw new Error('Respuesta de cuenta no válida.');
   return d;
  };
  const p=chain.then(execute,execute);chain=p.catch(()=>{});return p;
 }
 return {call,categories};
})();
