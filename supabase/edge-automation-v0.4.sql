-- EDGE Automation v0.4: independent source refresh, private collectors, source-aware snapshots.
-- Requires EDGE v0.3, edge_mvp_snapshot publisher and private http extension.
create or replace function public.edge_read_feed()
returns jsonb language sql stable security invoker set search_path='' as $$
with latest as (select max(fetched_at) t from public.edge_ingestion_runs),
good as (select max(fetched_at) t from public.edge_ingestion_runs where items_count>0),
-- Each source (and each Lever employer) retains its own latest nonempty observation set.
recent_group as (
 select distinct on (o.source_id,case when o.source_id='lever' then o.source_label else o.source_id end)
 o.source_id,case when o.source_id='lever' then o.source_label else o.source_id end grp,o.last_run_id
 from public.edge_opportunities o
 join public.edge_ingestion_runs r on r.id=o.last_run_id
 order by o.source_id,case when o.source_id='lever' then o.source_label else o.source_id end,r.fetched_at desc
),
items as (
 select jsonb_build_object(
  'id',o.id,'category',o.category,'signal',o.signal,'title',o.title,'value',o.value_text,
  'description',o.description,'source',o.source_label,'date',o.source_date,'url',o.source_url,
  'image',o.image_url,'imageAttribution',o.image_attribution,'risk',o.risk,
  'serverFirstSeen',o.first_seen_at,'serverLastSeen',o.last_seen_at,
  'serverObservations',coalesce(h.history,'[]'::jsonb)) item
 from public.edge_opportunities o join recent_group g on g.source_id=o.source_id
 and g.grp=case when o.source_id='lever' then o.source_label else o.source_id end
 and g.last_run_id=o.last_run_id
 left join lateral (
  select jsonb_agg(jsonb_build_object('at',a.observed_at,'value',a.value_text) order by a.observed_at) history
  from (select observed_at,value_text from public.edge_observations where opportunity_id=o.id order by observed_at desc limit 20) a
 ) h on true
 where o.last_seen_at >= now()-case when o.source_id='worldbank' then interval '14 days' else interval '7 days' end
 order by o.category,o.id limit 500
),
statuses as (
 select distinct on (s->>'name') s
 from public.edge_ingestion_runs r cross join lateral jsonb_array_elements(r.statuses) s
 where r.fetched_at >= now()-interval '30 days'
 order by s->>'name',r.fetched_at desc
)
select jsonb_build_object('storage','supabase','fetchedAt',(select t from good),
 'lastAttemptAt',(select t from latest),
 'stale',coalesce((select t from good)<now()-interval '24 hours',true),
 'items',coalesce((select jsonb_agg(item) from items),'[]'::jsonb),
 'statuses',coalesce((select jsonb_agg(s) from statuses),'[]'::jsonb));
$$;
revoke all on function public.edge_read_feed() from public,anon,authenticated;
grant execute on function public.edge_read_feed() to service_role;

-- Only fixed official API patterns; no external/user-provided URL, auth or secrets.
create or replace function edge_internal.edge_get_json(p_url text,p_max integer default 1000000)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare r edge_internal.http_response;
begin
 if p_url !~ '^https://(api\.worldbank\.org/v2/country/MEX/indicator/[A-Z.]+\?format=json&per_page=12|hacker-news\.firebaseio\.com/v0/(showstories\.json|item/[0-9]+\.json)|api\.lever\.co/v0/postings/(despegar|anotherco|emma-sleep|jumpcloud)\?mode=json|api\.gdeltproject\.org/api/v2/doc/doc\?)' then
  raise exception 'Unsupported source URL';
 end if;
 select * into r from edge_internal.http_get(p_url);
 if r.status<>200 or coalesce(r.content_type,'') not like 'application/json%' or length(r.content)>p_max then return null; end if;
 return r.content::jsonb;
exception when others then return null;
end $$;

create or replace function edge_internal.edge_collect_source(p_source text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare
 results jsonb:='[]'; j jsonb; v jsonb; o jsonb; rec record; n integer:=0;
 expected integer:=0; ok_calls integer:=0; failures integer:=0; nm text; title text; val text; loc text; u text; dt text;
begin
 select label into nm from public.edge_sources where id=p_source and enabled;
 if nm is null then return jsonb_build_object('items',results,'status',jsonb_build_object('name',p_source,'ok',false,'status','desactivada')); end if;
 if p_source='worldbank' then
  for rec in select * from (values ('NY.GDP.MKTP.CD','PIB nominal de México','USD'),('FP.CPI.TOTL.ZG','Inflación anual de México','%'),('IT.NET.USER.ZS','Población que usa internet en México','%'),('BX.KLT.DINV.CD.WD','Inversión extranjera directa neta de México','USD')) s(code,title,unit) loop
   expected:=expected+1;
   j:=edge_internal.edge_get_json('https://api.worldbank.org/v2/country/MEX/indicator/'||rec.code||'?format=json&per_page=12',300000);
   if jsonb_typeof(j->1) is distinct from 'array' then failures:=failures+1; continue; end if;
   select x into o from jsonb_array_elements(j->1) x where jsonb_typeof(x->'value')='number' and x->>'countryiso3code'='MEX' order by x->>'date' desc limit 1;
   if not found then failures:=failures+1; continue; end if;
   ok_calls:=ok_calls+1;
   val:=case when rec.unit='%' then trim_scale(round((o->>'value')::numeric,2))::text||'%' else 'USD '||to_char(round((o->>'value')::numeric,0),'FM999,999,999,999,999,999,990') end;
   results:=results||jsonb_build_array(jsonb_build_object('id','wb-'||rec.code,'category','Markets','signal','ECONOMIC DATA','title',rec.title,'value',val,'description','Última observación disponible ('||(o->>'date')||'); no equivale a dato intradía.','source',nm,'date',o->>'date','url','https://data.worldbank.org/indicator/'||rec.code||'?locations=MX','risk','Revisar periodo, metodología y revisiones.'));
  end loop;
  -- Do not replace the four-indicator snapshot with a partial set.
  if failures>0 then results:='[]'; end if;
 elsif p_source='hackernews' then
  j:=edge_internal.edge_get_json('https://hacker-news.firebaseio.com/v0/showstories.json',100000);
  if jsonb_typeof(j) is distinct from 'array' then expected:=1;failures:=1;
  else
   for rec in select x.value #>> '{}' as item_id from jsonb_array_elements(j) with ordinality x(value,ord) order by x.ord limit 8 loop
    expected:=expected+1;
    if rec.item_id !~ '^[0-9]{1,16}$' then failures:=failures+1;continue;end if;
    v:=edge_internal.edge_get_json('https://hacker-news.firebaseio.com/v0/item/'||rec.item_id||'.json',200000);
    if jsonb_typeof(v) is distinct from 'object' then failures:=failures+1;continue;end if;
    ok_calls:=ok_calls+1;
    if v->>'type' is distinct from 'story' or coalesce(v->>'dead','false')='true' or coalesce(v->>'deleted','false')='true' or nullif(v->>'title','') is null or coalesce(v->>'time','') !~ '^[0-9]{1,12}$' then continue;end if;
    dt:=to_char(to_timestamp((v->>'time')::double precision) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"');
    results:=results||jsonb_build_array(jsonb_build_object('id','hn-'||rec.item_id,'category','Trends','signal','NEW PRODUCT','title',left(v->>'title',500),'value',coalesce(v->>'score','0')||' puntos HN','description','Proyecto compartido en Show HN: señal de descubrimiento internacional, no prueba de demanda.','source',nm,'date',dt,'url','https://news.ycombinator.com/item?id='||rec.item_id,'risk','Contrastar producto, competencia y tracción; los votos no son ingresos.'));
   end loop;
   if failures>0 then results:='[]'; end if;
  end if;
 elsif p_source='lever' then
  for rec in select * from (values ('despegar','Despegar'),('anotherco','Another'),('emma-sleep','Emma'),('jumpcloud','JumpCloud')) b(board,company) loop
   expected:=expected+1;
   j:=edge_internal.edge_get_json('https://api.lever.co/v0/postings/'||rec.board||'?mode=json',8000000);
   if jsonb_typeof(j) is distinct from 'array' then failures:=failures+1;continue;end if;
   ok_calls:=ok_calls+1;
   for v in select x from jsonb_array_elements(j) x where (x->>'country'='MX' or concat_ws(' ',x#>>'{categories,location}',x#>>'{categories,allLocations}') ~* '(mexico|méxico|cdmx|guadalajara|monterrey|querétaro|queretaro|puebla|tijuana|mérida|merida)') and nullif(x->>'id','') is not null and nullif(x->>'text','') is not null and x->>'hostedUrl' ~ '^https://jobs\.lever\.co/' limit 8 loop
    loc:=coalesce(nullif(v#>>'{categories,location}',''),'México');
    results:=results||jsonb_build_array(jsonb_build_object('id','lever-'||(v->>'id'),'category','Career','signal','OPEN POSITION','title',left((v->>'text')||' · '||rec.company,500),'value',loc,'description','Vacante publicada en el portal de empleo de '||rec.company||coalesce(' · '||(v->>'workplaceType'),'')||'.','source',rec.company||' / Lever','date',null,'url',v->>'hostedUrl','risk','Confirmar vigencia y requisitos en el portal original. No se garantiza salario ni contratación.'));
   end loop;
  end loop;
 elsif p_source='gdelt' then
  expected:=1;
  j:=edge_internal.edge_get_json('https://api.gdeltproject.org/api/v2/doc/doc?query=%28Mexico%20OR%20M%C3%A9xico%29%20%28business%20OR%20startup%20OR%20empresa%29&mode=ArtList&format=json&maxrecords=12&timespan=3d&sort=DateDesc',1000000);
  if jsonb_typeof(j->'articles') is distinct from 'array' then failures:=1;
  else ok_calls:=1;
   for v in select x from jsonb_array_elements(j->'articles') x where nullif(x->>'title','') is not null and x->>'url' ~ '^https?://' limit 8 loop
    u:=v->>'url';
    dt:=v->>'seendate';
    if dt ~ '^[0-9]{8}T[0-9]{6}Z$' then dt:=substring(dt,1,4)||'-'||substring(dt,5,2)||'-'||substring(dt,7,2)||'T'||substring(dt,10,2)||':'||substring(dt,12,2)||':'||substring(dt,14,2)||'Z';end if;
    results:=results||jsonb_build_array(jsonb_build_object('id','gdelt-'||left(encode(sha256(convert_to(u,'UTF8')),'hex'),24),'category','Global','signal','NEWS SIGNAL','title',left(v->>'title',500),'value','Noticia detectada','description','Referencia indexada por GDELT. Consultar el artículo original para evaluar relevancia económica.','source',coalesce(v->>'domain','GDELT'),'date',dt,'url',u,'risk','No es verificación independiente ni recomendación.'));
   end loop;
  end if;
 else return jsonb_build_object('items',results,'status',jsonb_build_object('name',nm,'ok',false,'status','no habilitada para automatización'));end if;
 n:=jsonb_array_length(results);
 return jsonb_build_object('items',results,'status',jsonb_build_object('name',nm,'ok',n>0,'status',
  case when n=0 and failures>0 then 'consulta fallida; se conserva muestra anterior'
       when n=0 then 'sin resultados; verificar vigencia de muestra anterior'
       when failures>0 then n||' resultados; parcial ('||ok_calls||'/'||expected||' consultas)'
       else n||' resultados' end));
end $$;

create or replace function edge_internal.edge_refresh_source(p_source text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare packet jsonb; result jsonb; 
begin
 if p_source not in ('worldbank','hackernews','lever','gdelt') then raise exception 'Unsupported automated source';end if;
 -- Same source cannot overlap. Network calls do not hold the central ingestion lock.
 if not pg_try_advisory_xact_lock(749322,hashtext(p_source)) then return jsonb_build_object('source',p_source,'skipped','already running');end if;
 packet:=edge_internal.edge_collect_source(p_source);
 perform pg_advisory_xact_lock(749321,1);
 result:=public.edge_ingest_feed(jsonb_build_object('fetchedAt',clock_timestamp(),'items',packet->'items','statuses',jsonb_build_array(packet->'status')));
 return result||jsonb_build_object('source',p_source,'status',packet->'status');
end $$;

revoke all on function edge_internal.edge_get_json(text,integer) from public,anon,authenticated;
revoke all on function edge_internal.edge_collect_source(text) from public,anon,authenticated;
revoke all on function edge_internal.edge_refresh_source(text) from public,anon,authenticated;
-- Cron executes as postgres; no public callable refresh endpoint.
select public.edge_publish_mvp_snapshot();
