-- EDGE Life editorial source; manually reviewed original publisher pages, no external paid API.
insert into public.edge_sources(id,label,item_prefix) values('lifeeditorial','EDGE Life · Fuentes originales','life-');
CREATE OR REPLACE FUNCTION public.edge_ingest_feed(p_feed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  t timestamptz;
  rid uuid;
  n integer := 0;
  v jsonb;
  s jsonb;
  src text;
  old_value text;
  old_found boolean;
  new_value text;
begin
  if jsonb_typeof(p_feed->'items') is distinct from 'array' or
     jsonb_typeof(p_feed->'statuses') is distinct from 'array' then
    raise exception 'Invalid EDGE feed';
  end if;
  if jsonb_array_length(p_feed->'items') > 500 or jsonb_array_length(p_feed->'statuses') > 40 then
    raise exception 'EDGE feed too large';
  end if;
  t := (p_feed->>'fetchedAt')::timestamptz;
  if t is null or t > now()+interval '5 minutes' then raise exception 'Invalid fetch timestamp'; end if;
  perform pg_catalog.pg_advisory_xact_lock(749321,1);
  select id,items_count into rid,n from public.edge_ingestion_runs where fetched_at=t;
  if found then return jsonb_build_object('runId',rid,'items',n,'duplicate',true); end if;
  if exists (select 1 from public.edge_ingestion_runs where fetched_at>t) then
    raise exception 'Older snapshots must not overwrite newer data';
  end if;
  n:=0;
  insert into public.edge_ingestion_runs(fetched_at,statuses) values(t,p_feed->'statuses') returning id into rid;
  for v in select distinct on (x->>'id') x from jsonb_array_elements(p_feed->'items') as q(x)
    where jsonb_typeof(x)='object' and coalesce(x->>'demo','false')='false'
    order by x->>'id'
  loop
    select id into src from public.edge_sources where left(v->>'id',length(item_prefix))=item_prefix and enabled;
    if not found or coalesce(length(v->>'id'),0) not between 1 and 250
       or coalesce(length(v->>'title'),0) not between 1 and 500
       or coalesce(length(v->>'signal'),0) not between 1 and 80
       or not exists(select 1 from public.edge_categories where id=v->>'category') then continue; end if;
    if src in ('wbprocurement','indep','lifeeditorial') then
      if coalesce(v->>'deadlineDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then continue;end if;
      if (v->>'deadlineDate')::date <= (t at time zone 'UTC')::date then continue;end if;
    end if;
    new_value:=left(coalesce(v->>'value',''),1000);
    select value_text into old_value from public.edge_opportunities where id=v->>'id';
    old_found:=found;
    insert into public.edge_opportunities(id,source_id,category,signal,title,value_text,description,source_label,source_date,source_url,image_url,image_attribution,risk,first_seen_at,last_seen_at,last_run_id)
    values(v->>'id',src,v->>'category',v->>'signal',v->>'title',new_value,
      left(coalesce(v->>'description',''),4000),left(coalesce(v->>'source',src),300),
      left(v->>'date',100),case when v->>'url' ~ '^https?://' then left(v->>'url',3000) end,
      case when v->>'image' ~ '^https?://' then left(v->>'image',3000) end,
      left(v->>'imageAttribution',300),left(coalesce(v->>'risk',''),2000),t,t,rid)
    on conflict(id) do update set category=excluded.category,signal=excluded.signal,title=excluded.title,
      value_text=excluded.value_text,description=excluded.description,source_label=excluded.source_label,
      source_date=excluded.source_date,source_url=excluded.source_url,image_url=excluded.image_url,
      image_attribution=excluded.image_attribution,risk=excluded.risk,last_seen_at=excluded.last_seen_at,last_run_id=excluded.last_run_id;
    if src in ('wbprocurement','indep','lifeeditorial') then
      update public.edge_opportunities set deadline_date=(v->>'deadlineDate')::date,procurement_current=true where id=v->>'id';
    end if;
    if not old_found or old_value is distinct from new_value then
      insert into public.edge_observations(opportunity_id,run_id,observed_at,value_text) values(v->>'id',rid,t,new_value);
    end if;
    n:=n+1;
  end loop;
  update public.edge_ingestion_runs set items_count=n where id=rid;
  for s in select x from jsonb_array_elements(p_feed->'statuses') as q(x) loop
    update public.edge_sources e set last_attempt_at=t,
      last_success_at=case when s->>'ok'='true' then t else e.last_success_at end,
      last_status=left(coalesce(s->>'status','sin estado'),200),
      last_count=(select count(*) from public.edge_opportunities o where o.last_run_id=rid and o.source_id=e.id)
    where e.label=s->>'name';
  end loop;
  return jsonb_build_object('runId',rid,'items',n,'duplicate',false);
end $function$

;

CREATE OR REPLACE FUNCTION public.edge_publish_mvp_snapshot()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 s jsonb;
 a jsonb;
 st jsonb;
begin
 s:=public.edge_read_feed();
 -- Publish only fields and records from the existing public-source allowlist.
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',x->'id','category',x->'category','signal',x->'signal','title',x->'title',
   'value',x->'value','description',x->'description','source',x->'source',
   'date',x->'date','url',x->'url','risk',x->'risk',
   'deadlineDate',x->'deadlineDate','serverFirstSeen',x->'serverFirstSeen','serverLastSeen',x->'serverLastSeen',
   'serverObservations',coalesce(x->'serverObservations','[]'::jsonb),
   'edgeScore',edge_internal.edge_score_v1(o,now())
  ) order by x->>'category',x->>'id'),'[]'::jsonb) into a
 from jsonb_array_elements(s->'items') x
 join public.edge_opportunities o on o.id=x->>'id'
 where o.source_id in ('worldbank','hackernews','gdelt','lever','wbprocurement','indep','lifeeditorial');
 select coalesce(jsonb_agg(jsonb_build_object('name',x->'name','ok',x->'ok','status',x->'status')),'[]'::jsonb)
 into st from jsonb_array_elements(s->'statuses') x
 where x->>'name' in ('Banco Mundial','Hacker News','GDELT','Lever (4 empresas)','Banco Mundial · Licitaciones','INDEP · Avisos oficiales','EDGE Life · Fuentes originales');
 insert into public.edge_mvp_snapshot(id,payload,published_at)
 values(1,jsonb_build_object('storage','supabase','fetchedAt',s->'fetchedAt',
 'lastAttemptAt',s->'lastAttemptAt','stale',s->'stale','items',a,'statuses',st),now())
 on conflict(id) do update set payload=excluded.payload,published_at=excluded.published_at;
 return jsonb_array_length(a);
end $function$

;

CREATE OR REPLACE FUNCTION public.edge_read_feed()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with latest as (select max(fetched_at) t from public.edge_ingestion_runs),
good as (select max(fetched_at) t from public.edge_ingestion_runs where items_count>0),
-- Each source (and each Lever employer) retains its own latest nonempty observation set.
recent_group as (
 select distinct on (o.source_id,case when o.source_id in ('lever','lifeeditorial') then o.source_label else o.source_id end)
 o.source_id,case when o.source_id in ('lever','lifeeditorial') then o.source_label else o.source_id end grp,o.last_run_id
 from public.edge_opportunities o
 join public.edge_ingestion_runs r on r.id=o.last_run_id
 order by o.source_id,case when o.source_id in ('lever','lifeeditorial') then o.source_label else o.source_id end,r.fetched_at desc
),
items as (
 select jsonb_build_object(
  'id',o.id,'category',o.category,'signal',o.signal,'title',o.title,'value',o.value_text,
  'description',o.description,'source',o.source_label,'date',o.source_date,'url',o.source_url,
  'image',o.image_url,'imageAttribution',o.image_attribution,'risk',o.risk,
  'deadlineDate',o.deadline_date,'serverFirstSeen',o.first_seen_at,'serverLastSeen',o.last_seen_at,
  'serverObservations',coalesce(h.history,'[]'::jsonb)) item
 from public.edge_opportunities o join recent_group g on g.source_id=o.source_id
 and g.grp=case when o.source_id in ('lever','lifeeditorial') then o.source_label else o.source_id end
 and g.last_run_id=o.last_run_id
 left join lateral (
  select jsonb_agg(jsonb_build_object('at',a.observed_at,'value',a.value_text) order by a.observed_at) history
  from (select observed_at,value_text from public.edge_observations where opportunity_id=o.id order by observed_at desc limit 20) a
 ) h on true
 where not exists(select 1 from edge_admin_private.moderation m where m.opportunity_id=o.id and m.hidden) and (o.source_id<>'wbprocurement' or (o.procurement_current and o.deadline_date>(now() at time zone 'UTC')::date and o.last_seen_at>=now()-interval '48 hours')) and (o.source_id<>'indep' or (o.deadline_date>(now() at time zone 'America/Mexico_City')::date and o.last_seen_at>=now()-interval '48 hours')) and (o.source_id<>'lifeeditorial' or (o.deadline_date>(now() at time zone 'UTC')::date and o.last_seen_at>=now()-interval '48 hours')) and o.last_seen_at >= now()-case when o.source_id='worldbank' then interval '14 days' else interval '7 days' end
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
$function$

;

CREATE OR REPLACE FUNCTION edge_internal.edge_publish_member_archive()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',o.id,'category',o.category,'title',o.title,'signal',o.signal,'source',o.source_label,
 'value',o.value_text,'date',o.source_date,'url',o.source_url,
 'deadlineDate',o.deadline_date,'firstSeen',o.first_seen_at,'lastSeen',o.last_seen_at,
 'observationCount',coalesce(h.total,0),'observations',coalesce(h.history,'[]'::jsonb)
 ) order by o.last_seen_at desc,o.id),'[]'::jsonb) into a
 from (select * from public.edge_opportunities where source_id in ('worldbank','hackernews','gdelt','lever','wbprocurement','indep','lifeeditorial')
 and not exists(select 1 from edge_admin_private.moderation m where m.opportunity_id=edge_opportunities.id and m.hidden) and last_seen_at>=now()-interval '30 days' order by last_seen_at desc,id limit 200) o
 left join lateral(select (select count(*) from public.edge_observations where opportunity_id=o.id) total,
 (select jsonb_agg(jsonb_build_object('at',s.observed_at,'value',s.value_text) order by s.observed_at desc)
 from (select observed_at,value_text from public.edge_observations where opportunity_id=o.id order by observed_at desc limit 100) s) history) h on true;
 insert into public.edge_member_archive(id,payload,published_at)
 values(1,jsonb_build_object('version','1.0','publishedAt',now(),'windowDays',30,'maxRecords',200,'maxObservationsPerRecord',100,'items',a),now())
 on conflict(id) do update set payload=excluded.payload,published_at=excluded.published_at;
 return jsonb_array_length(a);
end $function$

;
