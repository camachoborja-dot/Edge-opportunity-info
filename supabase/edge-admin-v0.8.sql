-- EDGE Admin 0.8. Dedicated internal authorization, moderation and append-only audit.
-- No administrator, real membership, new provider, payment or credentials created here.
create schema edge_admin_private;
revoke all on schema edge_admin_private from public,anon,authenticated;
grant usage on schema edge_admin_private to authenticated,service_role;
create table edge_admin_private.admins(
 user_id uuid primary key references auth.users(id) on delete cascade,
 active boolean not null default true,
 created_at timestamptz not null default now()
);
create table edge_admin_private.moderation(
 opportunity_id text primary key references public.edge_opportunities(id) on delete cascade,
 hidden boolean not null default false,
 reason text not null check(length(reason) between 3 and 500),
 changed_by uuid references auth.users(id) on delete set null,
 changed_at timestamptz not null default now()
);
create table edge_admin_private.audit(
 id uuid primary key default gen_random_uuid(),
 actor_id uuid references auth.users(id) on delete set null,
 action text not null,
 target text not null,
 detail jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index edge_admin_audit_time_idx on edge_admin_private.audit(created_at desc);
create index edge_admin_audit_actor_idx on edge_admin_private.audit(actor_id);
create index edge_admin_moderation_actor_idx on edge_admin_private.moderation(changed_by);
alter table edge_admin_private.admins enable row level security;
alter table edge_admin_private.moderation enable row level security;
alter table edge_admin_private.audit enable row level security;
revoke all on all tables in schema edge_admin_private from public,anon,authenticated;
grant select on edge_admin_private.moderation to service_role;
-- Definer boundary is in an internal, non-exposed schema, not a public RPC.
-- Public invoker wrapper is deliberately narrow. Check allowlist + verified user + active session
-- on EVERY action. No email matching or editable user_metadata for authorization.
create function edge_admin_private.dispatch(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid(); jwt jsonb := auth.jwt(); sid uuid; elevated boolean;
 out jsonb; src text; record_id text; target_user uuid; reason text; next_state boolean;
 job_name text; jid bigint; current_hidden boolean; days int; period_end timestamptz; previous jsonb;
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
    'activeJobs',(select count(*) from cron.job where jobname in ('edge-worldbank-daily','edge-hackernews-2h','edge-lever-3h') and active),
    'successfulCronRuns',(select count(*) from cron.job_run_details d join cron.job j on j.jobid=d.jobid where j.jobname in ('edge-worldbank-daily','edge-hackernews-2h','edge-lever-3h') and d.status='succeeded'),
    'mrr',null,'churn',null,'paidConversion',null,'billingEnabled',false),
  'categories',coalesce((select jsonb_agg(x order by x->>'category') from (select jsonb_build_object('category',c.id,'label',c.label,'stored',count(o.id)) x from public.edge_categories c left join public.edge_opportunities o on o.category=c.id group by c.id,c.label) a),'[]'::jsonb),
  'sources',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'label',s.label,'enabled',s.enabled,'lastAttempt',s.last_attempt_at,'lastSuccess',s.last_success_at,'status',s.last_status,'count',s.last_count,'schedule',j.schedule,'jobActive',j.active) order by s.id)
   from public.edge_sources s left join cron.job j on j.jobname=case s.id when 'worldbank' then 'edge-worldbank-daily' when 'hackernews' then 'edge-hackernews-2h' when 'lever' then 'edge-lever-3h' else null end),'[]'::jsonb),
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
  job_name:=case src when 'worldbank' then 'edge-worldbank-daily' when 'hackernews' then 'edge-hackernews-2h' when 'lever' then 'edge-lever-3h' end;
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
end $$;
revoke all on function edge_admin_private.dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function edge_admin_private.dispatch(text,jsonb) to authenticated;
create function public.edge_admin_action(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
 select edge_admin_private.dispatch(p_action,p_payload)
$$;
revoke all on function public.edge_admin_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.edge_admin_action(text,jsonb) to authenticated;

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
  'serverFirstSeen',o.first_seen_at,'serverLastSeen',o.last_seen_at,
  'serverObservations',coalesce(h.history,'[]'::jsonb)) item
 from public.edge_opportunities o join recent_group g on g.source_id=o.source_id
 and g.grp=case when o.source_id='lever' then o.source_label else o.source_id end
 and g.last_run_id=o.last_run_id
 left join lateral (
  select jsonb_agg(jsonb_build_object('at',a.observed_at,'value',a.value_text) order by a.observed_at) history
  from (select observed_at,value_text from public.edge_observations where opportunity_id=o.id order by observed_at desc limit 20) a
 ) h on true
 where not exists(select 1 from edge_admin_private.moderation m where m.opportunity_id=o.id and m.hidden) and o.last_seen_at >= now()-case when o.source_id='worldbank' then interval '14 days' else interval '7 days' end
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
 'firstSeen',o.first_seen_at,'lastSeen',o.last_seen_at,
 'observationCount',coalesce(h.total,0),'observations',coalesce(h.history,'[]'::jsonb)
 ) order by o.last_seen_at desc,o.id),'[]'::jsonb) into a
 from (select * from public.edge_opportunities where source_id in ('worldbank','hackernews','gdelt','lever')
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

revoke all on function public.edge_read_feed() from public,anon,authenticated;
grant execute on function public.edge_read_feed() to service_role;
revoke all on function edge_internal.edge_publish_member_archive() from public,anon,authenticated;
grant execute on function edge_internal.edge_publish_member_archive() to service_role;
select public.edge_publish_mvp_snapshot();
