-- EDGE Launch: public CC BY 4.0 World Bank procurement notices.
-- Source: https://datacatalog.worldbank.org/search/dataset/0037795/world-bank-procurement-notices
-- Geographic scope: Mexico and selected Latin American countries; no eligibility guarantee.
-- No keys, paid API, payment provider or user records.
alter table public.edge_opportunities add column deadline_date date;
alter table public.edge_opportunities add column procurement_current boolean not null default false;
insert into public.edge_sources(id,label,item_prefix) values('wbprocurement','Banco Mundial · Licitaciones','wbproc-');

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
    if src='wbprocurement' and (coalesce(v->>'deadlineDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}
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
    if src='wbprocurement' then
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
 or (v->>'deadlineDate')::date <= (t at time zone 'UTC')::date) then continue;end if;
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
  'deadlineDate',o.deadline_date,'serverFirstSeen',o.first_seen_at,'serverLastSeen',o.last_seen_at,
  'serverObservations',coalesce(h.history,'[]'::jsonb)) item
 from public.edge_opportunities o join recent_group g on g.source_id=o.source_id
 and g.grp=case when o.source_id='lever' then o.source_label else o.source_id end
 and g.last_run_id=o.last_run_id
 left join lateral (
  select jsonb_agg(jsonb_build_object('at',a.observed_at,'value',a.value_text) order by a.observed_at) history
  from (select observed_at,value_text from public.edge_observations where opportunity_id=o.id order by observed_at desc limit 20) a
 ) h on true
 where not exists(select 1 from edge_admin_private.moderation m where m.opportunity_id=o.id and m.hidden) and (o.source_id<>'wbprocurement' or (o.procurement_current and o.deadline_date>(now() at time zone 'UTC')::date and o.last_seen_at>=now()-interval '48 hours')) and o.last_seen_at >= now()-case when o.source_id='worldbank' then interval '14 days' else interval '7 days' end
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
 where o.source_id in ('worldbank','hackernews','gdelt','lever','wbprocurement');
 select coalesce(jsonb_agg(jsonb_build_object('name',x->'name','ok',x->'ok','status',x->'status')),'[]'::jsonb)
 into st from jsonb_array_elements(s->'statuses') x
 where x->>'name' in ('Banco Mundial','Hacker News','GDELT','Lever (4 empresas)','Banco Mundial · Licitaciones');
 insert into public.edge_mvp_snapshot(id,payload,published_at)
 values(1,jsonb_build_object('storage','supabase','fetchedAt',s->'fetchedAt',
 'lastAttemptAt',s->'lastAttemptAt','stale',s->'stale','items',a,'statuses',st),now())
 on conflict(id) do update set payload=excluded.payload,published_at=excluded.published_at;
 return jsonb_array_length(a);
end $function$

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
 from (select * from public.edge_opportunities where source_id in ('worldbank','hackernews','gdelt','lever','wbprocurement')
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

CREATE OR REPLACE FUNCTION edge_admin_private.dispatch(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 uid uuid := auth.uid(); jwt jsonb := auth.jwt(); sid uuid; elevated boolean;
 out jsonb; src text; record_id text; target_user uuid; reason text; next_state boolean;
 job_name text; jid bigint; current_hidden boolean; days int;
begin
 if uid is null or coalesce(jwt->>'is_anonymous','false')<>'false'
 or coalesce(jwt->>'session_id','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 then raise insufficient_privilege using message='Administrator session required';end if;
 sid:=(jwt->>'session_id')::uuid;
 if not exists(select 1 from edge_admin_private.admins a join auth.users u on u.id=a.user_id
 join auth.sessions s on s.user_id=u.id and s.id=sid
 where a.user_id=uid and a.active and u.email_confirmed_at is not null and not u.is_anonymous
 and (u.banned_until is null or u.banned_until<=now()) and (s.not_after is null or s.not_after>now()))
 then raise insufficient_privilege using message='Administrator access denied';end if;
 elevated:=coalesce(jwt->>'aal','')='aal2' and exists(select 1 from auth.sessions s
 where s.id=sid and s.user_id=uid and s.aal::text='aal2');
 if p_action='access' then return jsonb_build_object('admin',true,'mfaVerified',elevated);end if;
 if not elevated then raise insufficient_privilege using message='MFA required for administrator operations';end if;
 if p_action='dashboard' then
  return jsonb_build_object(
  'generatedAt',now(),
  'metrics',jsonb_build_object(
    'stored',(select count(*) from public.edge_opportunities),
    'published',coalesce((select jsonb_array_length(payload->'items') from public.edge_mvp_snapshot where id=1),0),
    'archive',coalesce((select jsonb_array_length(payload->'items') from public.edge_member_archive where id=1),0),
    'observations',(select count(*) from public.edge_observations),
    'ingestionRuns',(select count(*) from public.edge_ingestion_runs),
    'hidden',(select count(*) from edge_admin_private.moderation where hidden),
    'registered',(select count(*) from auth.users where not is_anonymous),
    'confirmed',(select count(*) from auth.users where not is_anonymous and email_confirmed_at is not null),
    'interested',(select count(*) from public.edge_membership_interest),
    'premiumAccess',(select count(*) from public.edge_memberships where status in ('active','trialing') and period_start<=now() and period_end>now()),
    'activeJobs',(select count(*) from cron.job where jobname in ('edge-worldbank-daily','edge-hackernews-2h','edge-lever-3h','edge-procurement-daily') and active),
    'successfulCronRuns',(select count(*) from cron.job_run_details d join cron.job j on j.jobid=d.jobid where j.jobname in ('edge-worldbank-daily','edge-hackernews-2h','edge-lever-3h','edge-procurement-daily') and d.status='succeeded'),
    'mrr',null,'churn',null,'paidConversion',null,'billingEnabled',false),
  'categories',coalesce((select jsonb_agg(x order by x->>'category') from (select jsonb_build_object('category',c.id,'label',c.label,'stored',count(o.id)) x from public.edge_categories c left join public.edge_opportunities o on o.category=c.id group by c.id,c.label) a),'[]'::jsonb),
  'sources',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'label',s.label,'enabled',s.enabled,'lastAttempt',s.last_attempt_at,'lastSuccess',s.last_success_at,'status',s.last_status,'count',s.last_count,'schedule',j.schedule,'jobActive',j.active) order by s.id)
   from public.edge_sources s left join cron.job j on j.jobname=case s.id when 'worldbank' then 'edge-worldbank-daily' when 'hackernews' then 'edge-hackernews-2h' when 'lever' then 'edge-lever-3h' when 'wbprocurement' then 'edge-procurement-daily' else null end),'[]'::jsonb),
  'runs',coalesce((select jsonb_agg(jsonb_build_object('at',r.fetched_at,'count',r.items_count,'statuses',r.statuses) order by r.fetched_at desc) from (select * from public.edge_ingestion_runs order by fetched_at desc limit 20) r),'[]'::jsonb),
  'opportunities',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'title',o.title,'category',o.category,'source',o.source_label,'value',o.value_text,'lastSeen',o.last_seen_at,'url',o.source_url,'hidden',coalesce(m.hidden,false),'reason',m.reason) order by o.last_seen_at desc,o.id) from (select * from public.edge_opportunities order by last_seen_at desc,id limit 200) o left join edge_admin_private.moderation m on m.opportunity_id=o.id),'[]'::jsonb),
  'users',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'createdAt',u.created_at,'confirmed',u.email_confirmed_at is not null,'status',coalesce(m.status,'free'),'periodEnd',m.period_end,'premium',coalesce(m.status in ('active','trialing') and m.period_start<=now() and m.period_end>now(),false),'interested',i.user_id is not null) order by u.created_at desc) from (select id,email,created_at,email_confirmed_at from auth.users where not is_anonymous order by created_at desc limit 100) u left join public.edge_memberships m on m.user_id=u.id left join public.edge_membership_interest i on i.user_id=u.id),'[]'::jsonb),
  'audit',coalesce((select jsonb_agg(jsonb_build_object('at',a.created_at,'actor',a.actor_id,'action',a.action,'target',a.target,'detail',a.detail) order by a.created_at desc) from (select * from edge_admin_private.audit order by created_at desc limit 30) a),'[]'::jsonb),
  'limits',jsonb_build_object('opportunities',200,'users',100,'runs',20,'audit',30));
 end if;
 -- Every mutation requires a live MFA-verified admin session and explicit confirmation + reason.
 if p_action not in ('moderate','source_set','pilot_access','pilot_revoke') then raise exception 'Unknown action' using errcode='22023';end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or p_payload->'confirm' is distinct from 'true'::jsonb then raise exception 'Explicit confirmation required' using errcode='22023';end if;
 reason:=btrim(coalesce(p_payload->>'reason',''));
 if length(reason) not between 3 and 500 then raise exception 'Reason required (3-500 chars)' using errcode='22023';end if;
 if p_action='moderate' then
  record_id:=p_payload->>'id';
  if record_id is null or length(record_id)>250 or jsonb_typeof(p_payload->'hidden') is distinct from 'boolean' or not exists(select 1 from public.edge_opportunities where id=record_id) then raise exception 'Invalid opportunity' using errcode='22023';end if;
  next_state:=(p_payload->>'hidden')::boolean;
  perform pg_advisory_xact_lock(749321,1);
  select coalesce(m.hidden,false) into current_hidden from edge_admin_private.moderation m where m.opportunity_id=record_id;
  if coalesce(current_hidden,false)=next_state then return jsonb_build_object('ok',true,'changed',false);end if;
  insert into edge_admin_private.moderation(opportunity_id,hidden,reason,changed_by) values(record_id,next_state,reason,uid)
  on conflict(opportunity_id) do update set hidden=excluded.hidden,reason=excluded.reason,changed_by=excluded.changed_by,changed_at=now();
  perform public.edge_publish_mvp_snapshot();
  insert into edge_admin_private.audit(actor_id,action,target,detail) values(uid,p_action,record_id,jsonb_build_object('hidden',next_state,'reason',reason));
 elsif p_action='source_set' then
  src:=p_payload->>'id';
  job_name:=case src when 'worldbank' then 'edge-worldbank-daily' when 'hackernews' then 'edge-hackernews-2h' when 'lever' then 'edge-lever-3h' when 'wbprocurement' then 'edge-procurement-daily' end;
  if job_name is null or jsonb_typeof(p_payload->'enabled') is distinct from 'boolean' then raise exception 'Only existing scheduled sources can be changed' using errcode='22023';end if;
  next_state:=(p_payload->>'enabled')::boolean;
  if not pg_try_advisory_xact_lock(749322,hashtext(src)) then raise exception 'Source currently refreshing; retry later' using errcode='55000';end if;
  select jobid into jid from cron.job where jobname=job_name;
  if jid is null then raise exception 'Scheduled job unavailable' using errcode='55000';end if;
  perform cron.alter_job(job_id=>jid,active=>next_state);
  update public.edge_sources set enabled=next_state where id=src;
  insert into edge_admin_private.audit(actor_id,action,target,detail) values(uid,p_action,src,jsonb_build_object('enabled',next_state,'reason',reason));
 else
  if coalesce(p_payload->>'userId','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then raise exception 'Invalid account' using errcode='22023';end if;
  target_user:=(p_payload->>'userId')::uuid;
  if not exists(select 1 from auth.users where id=target_user and email_confirmed_at is not null and not is_anonymous) then raise exception 'Verified account required' using errcode='22023';end if;
  -- This is a complimentary pilot entitlement, never a payment or paid subscription.
  -- Guard until a later billing integration explicitly changes this implementation.
  if exists(select 1 from public.edge_plans where billing_enabled) then raise exception 'Pilot membership control unavailable' using errcode='55000';end if;
  if p_action='pilot_access' then
   if coalesce(p_payload->>'days','') !~ '^[0-9]{1,2}$' then raise exception 'Choose 1-30 days' using errcode='22023';end if;
   days:=(p_payload->>'days')::int;
   if days not between 1 and 30 then raise exception 'Choose 1-30 days' using errcode='22023';end if;
   insert into public.edge_memberships(user_id,plan_id,status,period_start,period_end,cancel_at_period_end)
   values(target_user,'member','trialing',now(),now()+make_interval(days=>days),true)
   on conflict(user_id) do update set status='trialing',period_start=excluded.period_start,period_end=excluded.period_end,cancel_at_period_end=true,updated_at=now()
   where public.edge_memberships.status<>'active';
   if not found then raise exception 'Active membership cannot be overwritten by pilot' using errcode='55000';end if;
   insert into edge_admin_private.audit(actor_id,action,target,detail) values(uid,p_action,target_user::text,jsonb_build_object('days',days,'reason',reason,'complimentary',true));
  else
   update public.edge_memberships set status='canceled',updated_at=now(),cancel_at_period_end=false where user_id=target_user and status='trialing';
   if not found then raise exception 'No complimentary trial to revoke' using errcode='55000';end if;
   insert into edge_admin_private.audit(actor_id,action,target,detail) values(uid,p_action,target_user::text,jsonb_build_object('reason',reason,'complimentary',true));
  end if;
 end if;
 return jsonb_build_object('ok',true,'changed',true);
end $function$

;

-- One fixed official URL. Never fetch an externally supplied URL or accept user input.
create function edge_internal.edge_refresh_procurement()
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare
 response edge_internal.http_response; body jsonb; v jsonb; items jsonb:='[]'; packet jsonb;
 total int; deadline date; origin date; title text; country text; state text:='consulta fallida';
 valid boolean:=false; result jsonb; cutoff date:=(now() at time zone 'UTC')::date+1;
 endpoint text; source_label text:='Banco Mundial · Licitaciones';
begin
 if not exists(select 1 from public.edge_sources s where s.id='wbprocurement' and s.enabled) then return jsonb_build_object('skipped','disabled');end if;
 if not pg_try_advisory_xact_lock(749322,hashtext('wbprocurement')) then return jsonb_build_object('skipped','already running');end if;
 endpoint:='https://search.worldbank.org/api/v2/procnotices?format=json&rows=100&fl=id,notice_type,notice_status,noticedate,submission_deadline_date,project_ctry_name,project_id,project_name,bid_description&srt=submission_deadline_date&order=asc&apilang=en&srce=both&notice_type_exact=Invitation%20for%20Bids%5EInvitation%20for%20Prequalification%5ERequest%20for%20Expression%20of%20Interest&deadline_strdate='||to_char(cutoff,'YYYY-MM-DD')||'&project_ctry_name_exact=Mexico%5EColombia%5EPeru%5EChile%5EArgentina%5EBrazil%5ECosta%20Rica%5EGuatemala%5EDominican%20Republic';
 begin
  select * into response from edge_internal.http_get(endpoint);
  if response.status=200 and length(response.content)<2000000 and left(ltrim(response.content),1)='{' then
   body:=response.content::jsonb;
   if jsonb_typeof(body->'procnotices')='array' and coalesce(body->>'total','')~'^[0-9]{1,6}$' then
    total:=(body->>'total')::int;
    -- Complete sample only: avoid treating a truncated response as a cancellation.
    if total<=100 and jsonb_array_length(body->'procnotices')=total then
     valid:=true;
     for v in select x from jsonb_array_elements(body->'procnotices') x loop
      country:=v->>'project_ctry_name';
      if coalesce(v->>'id','') !~ '^OP[0-9]{5,16}$' or v->>'notice_status' is distinct from 'Published'
      or country is null or country not in ('Mexico','Colombia','Peru','Chile','Argentina','Brazil','Costa Rica','Guatemala','Dominican Republic')
      or v->>'notice_type' not in ('Invitation for Bids','Invitation for Prequalification','Request for Expression of Interest')
      or coalesce(v->>'submission_deadline_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then continue;end if;
      begin deadline:=left(v->>'submission_deadline_date',10)::date;exception when others then continue;end;
      if deadline<cutoff then continue;end if;
      title:=left(btrim(coalesce(v->>'bid_description','')),500);if title='' then continue;end if;
      origin:=null;begin if coalesce(v->>'noticedate','') ~ '^[0-9]{2}-[A-Za-z]{3}-[0-9]{4}$' then origin:=to_date(v->>'noticedate','DD-Mon-YYYY');end if;exception when others then origin:=null;end;
      items:=items||jsonb_build_array(jsonb_build_object(
        'id','wbproc-'||(v->>'id'),'category','Business','signal','PROCUREMENT NOTICE','title',title,
        'value','Cierre informado: '||deadline::text,'deadlineDate',deadline::text,
        'description',country||' · '||coalesce(v->>'notice_type','Aviso de licitación')||' · Proyecto: '||coalesce(v->>'project_name',v->>'project_id','Consultar fuente')||'. Datos del Banco Mundial (CC BY 4.0), adaptados por EDGE.',
        'source',source_label,'date',origin::text,'url','https://projects.worldbank.org/en/projects-operations/procurement-detail/'||(v->>'id'),
        'risk','Confirmar vigencia, hora local de cierre, requisitos, elegibilidad y condiciones en el aviso oficial. No se garantiza adjudicación, margen ni acceso para proveedores mexicanos.'
      ));
     end loop;
     state:=jsonb_array_length(items)||' avisos publicados con fecha de cierre futura';
    else state:='muestra incompleta; no se reemplaza la anterior';end if;
   end if;
  end if;
 exception when others then valid:=false;items:='[]';state:='consulta fallida';end;
 perform pg_advisory_xact_lock(749321,1);
 if not exists(select 1 from public.edge_sources s where s.id='wbprocurement' and s.enabled) then return jsonb_build_object('skipped','disabled');end if;
 if valid then update public.edge_opportunities set procurement_current=false where source_id='wbprocurement';end if;
 packet:=jsonb_build_object('fetchedAt',clock_timestamp(),'items',items,'statuses',jsonb_build_array(jsonb_build_object('name',source_label,'ok',valid,'status',state)));
 result:=public.edge_ingest_feed(packet);
 -- Publish again after metadata and source status updates, including empty successful samples.
 perform public.edge_publish_mvp_snapshot();
 return result||jsonb_build_object('valid',valid,'status',state);
end $$;
revoke all on function edge_internal.edge_refresh_procurement() from public,anon,authenticated;
