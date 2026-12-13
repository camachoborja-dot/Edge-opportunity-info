-- EDGE Editorial Engine 3.0: private review queue and transactional publication.
-- The existing live-session/AAL2 administrator gate is the only app entry point.
create table edge_admin_private.editorial_candidates (
 id uuid primary key default gen_random_uuid(),
 canonical_url text not null unique check(length(canonical_url) between 12 and 3000),
 state text not null default 'pending' check(state in ('pending','approved','rejected','withdrawn')),
 revision integer not null default 1 check(revision>0),
 item jsonb not null check(jsonb_typeof(item)='object' and octet_length(item::text)<=16000),
 brief jsonb not null check(jsonb_typeof(brief)='object' and octet_length(brief::text)<=16000),
 evidence text not null check(length(evidence) between 20 and 4000),
 source_checked_at timestamptz not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 actor_id uuid references auth.users(id) on delete set null,
 reason text not null check(length(reason) between 3 and 500)
);
alter table edge_admin_private.editorial_candidates enable row level security;
revoke all on edge_admin_private.editorial_candidates from public,anon,authenticated,service_role;
create index edge_editorial_candidates_state_updated on edge_admin_private.editorial_candidates(state,updated_at desc);
create function edge_admin_private.editorial_canonical_url(v text)
returns text language sql immutable security invoker set search_path='' as $$
 select rtrim(regexp_replace(regexp_replace(split_part(btrim(v),'#',1),'([?&])(utm_[a-zA-Z0-9_]+|fbclid|gclid)=[^&]*','\1','g'),'[?&]+$',''),'/')
$$;
revoke all on function edge_admin_private.editorial_canonical_url(text) from public,anon,authenticated,service_role;
create function edge_admin_private.editorial_queue()
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'counts',jsonb_build_object('pending',(select count(*) from edge_admin_private.editorial_candidates where state='pending'),'approved',(select count(*) from edge_admin_private.editorial_candidates where state='approved'),'rejected',(select count(*) from edge_admin_private.editorial_candidates where state='rejected'),'withdrawn',(select count(*) from edge_admin_private.editorial_candidates where state='withdrawn'),'needsRecheck',(select count(*) from edge_admin_private.editorial_candidates where state='pending' and source_checked_at<now()-interval '24 hours'),'liveReviews',(select count(*) from public.edge_editorial_briefs b where b.status='approved' and b.expires_at>now() and exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x where x->>'id'=b.opportunity_id))),
  'candidates',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'revision',c.revision,'state',c.state,'item',c.item,'brief',c.brief,'evidence',c.evidence,'sourceCheckedAt',c.source_checked_at,'updatedAt',c.updated_at,'reason',c.reason,'publicId',case when c.state in ('approved','withdrawn') then 'life-ed-'||c.id::text end,'expiresAt',b.expires_at) order by case c.state when 'pending' then 0 when 'approved' then 1 else 2 end,c.updated_at desc) from (select * from edge_admin_private.editorial_candidates order by case state when 'pending' then 0 when 'approved' then 1 else 2 end,updated_at desc limit 100) c left join public.edge_editorial_briefs b on b.opportunity_id='life-ed-'||c.id::text),'[]'::jsonb),
  'limit',100);
$$;
revoke all on function edge_admin_private.editorial_queue() from public,anon,authenticated,service_role;

create function edge_admin_private.editorial_command(p_action text,p jsonb,actor uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
#variable_conflict use_variable
declare
 c edge_admin_private.editorial_candidates%rowtype; raw_item jsonb; raw_brief jsonb;
 item jsonb; brief jsonb; expected jsonb; feature jsonb; x jsonb;
 checked timestamptz; stamp timestamptz; expiry timestamptz; deadline date; origin date;
 candidate_id uuid; rev integer; url text; canonical text; reason text; evidence text; k text;
 record_id text; run_result jsonb; result_state text;
begin
 if p_action not in ('editorial_stage','editorial_approve','editorial_reject','editorial_withdraw') then raise exception 'Unknown editorial operation' using errcode='22023';end if;
 if p is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>48000 or p->'confirm' is distinct from 'true'::jsonb then raise exception 'Explicit confirmation and bounded payload required' using errcode='22023';end if;
 reason:=btrim(coalesce(p->>'reason',''));
 if length(reason) not between 3 and 500 then raise exception 'Reason required (3-500 chars)' using errcode='22023';end if;
 perform pg_advisory_xact_lock(749321,1);
 stamp:=clock_timestamp();
 if p ? 'id' then
  if coalesce(p->>'id','')!~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' or coalesce(p->>'revision','')!~'^[0-9]{1,9}$' then raise exception 'Valid candidate and revision required' using errcode='22023';end if;
  candidate_id:=(p->>'id')::uuid;rev:=(p->>'revision')::integer;
  select * into c from edge_admin_private.editorial_candidates where id=candidate_id for update;
  if not found or c.revision<>rev then raise exception 'Candidate changed; refresh and review again' using errcode='55000';end if;
 elsif p_action<>'editorial_stage' then raise exception 'Candidate ID required' using errcode='22023';end if;
 if p_action='editorial_stage' then
  raw_item:=p->'item';raw_brief:=p->'brief';evidence:=btrim(coalesce(p->>'evidence',''));
  if jsonb_typeof(raw_item) is distinct from 'object' or jsonb_typeof(raw_brief) is distinct from 'object' or length(evidence) not between 20 and 4000 then raise exception 'Item, brief and source evidence required' using errcode='22023';end if;
  if candidate_id is not null and c.state='approved' then raise exception 'Withdraw approved candidate before revising' using errcode='55000';end if;
  checked:=(p->>'sourceCheckedAt')::timestamptz;
  if checked is null or checked>stamp+interval '1 minute' or checked<stamp-interval '24 hours' then raise exception 'Recent source review required (24h)' using errcode='22023';end if;
  url:=btrim(coalesce(raw_item->>'url',''));
  if length(url)>3000 or url!~'^https://[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}([/?#]|$)' or url~'[[:space:]<>\\]' then raise exception 'HTTPS original provider URL required' using errcode='22023';end if;
  canonical:=edge_admin_private.editorial_canonical_url(url);
  if candidate_id is not null and canonical<>c.canonical_url then raise exception 'Use a new candidate for another source URL' using errcode='22023';end if;
  if exists(select 1 from edge_admin_private.editorial_candidates q where q.canonical_url=canonical and q.id is distinct from candidate_id) or exists(select 1 from public.edge_opportunities o where o.source_url is not null and edge_admin_private.editorial_canonical_url(o.source_url)=canonical and (candidate_id is null or o.id<>'life-ed-'||candidate_id::text)) then raise exception 'Duplicate original source URL' using errcode='23505';end if;
  if not exists(select 1 from public.edge_categories where id=raw_item->>'category') or coalesce(raw_item->>'signal','') not in ('EVENT','NEW ACCESS','NEW LISTING','NEW PRODUCT','OFFICIAL DATA','PRESALE','AUTHORIZED LISTING','PRICE DROP','OPEN POSITION','RECOMMENDATION','OTHER') then raise exception 'Invalid category or editorial signal' using errcode='22023';end if;
  foreach k in array array['title','description','source','risk'] loop
   if jsonb_typeof(raw_item->k) is distinct from 'string' or length(btrim(raw_item->>k))<3 then raise exception 'Missing item field %',k using errcode='22023';end if;
  end loop;
  if length(raw_item->>'title')>500 or length(raw_item->>'description')>4000 or length(raw_item->>'source')>300 or length(raw_item->>'risk')>2000 or length(coalesce(raw_item->>'value',''))>1000 then raise exception 'Item fields too long' using errcode='22023';end if;
  if raw_item->>'date' is not null then
   if (raw_item->>'date')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'Use YYYY-MM-DD original source date' using errcode='22023';end if;
   origin:=(raw_item->>'date')::date;
   if origin>(checked at time zone 'UTC')::date then raise exception 'Future source publication date' using errcode='22023';end if;
  end if;
  if raw_item->>'deadlineDate' is not null then
   if (raw_item->>'deadlineDate')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'Use YYYY-MM-DD deadline' using errcode='22023';end if;
   deadline:=(raw_item->>'deadlineDate')::date;
   if deadline<=(stamp at time zone 'UTC')::date then raise exception 'Past or same-day deadline cannot be published by this MVP' using errcode='22023';end if;
  end if;
  item:=jsonb_build_object('category',raw_item->>'category','signal',raw_item->>'signal','title',raw_item->>'title','description',raw_item->>'description','source',raw_item->>'source','risk',raw_item->>'risk','value',coalesce(raw_item->>'value',''),'url',url,'date',origin,'deadlineDate',deadline);
  if raw_brief->>'version' is distinct from '1.0' or raw_brief->>'economicEvidence' is distinct from 'not_verified' then raise exception 'Editorial version or evidence classification invalid' using errcode='22023';end if;
  brief:=jsonb_build_object('version','1.0','economicEvidence','not_verified');
  foreach k in array array['headline','summary','whyOpportunity','audience','cta','basis'] loop
   if jsonb_typeof(raw_brief->k) is distinct from 'string' or length(btrim(raw_brief->>k)) not between 3 and 2000 then raise exception 'Missing or too long editorial field %',k using errcode='22023';end if;
   brief:=brief||jsonb_build_object(k,raw_brief->k);
  end loop;
  foreach k in array array['advantages','risks','unknowns','steps'] loop
   if jsonb_typeof(raw_brief->k) is distinct from 'array' then raise exception 'List required: %',k using errcode='22023';end if;
   if jsonb_array_length(raw_brief->k) not between 1 and 6 or exists(select 1 from jsonb_array_elements(raw_brief->k) v where jsonb_typeof(v)<>'string' or length(btrim(v #>> '{}')) not between 3 and 700) then raise exception 'Invalid list: %',k using errcode='22023';end if;
   brief:=brief||jsonb_build_object(k,raw_brief->k);
  end loop;
  feature:=edge_learning_private.edge_clean_interest_features(raw_brief->'interestFeatures');
  if feature='{}'::jsonb or feature->>'type' is null or feature->>'scope' is null or jsonb_array_length(feature->'topics')=0 then raise exception 'Editorial desk, type, scope and approved topic required' using errcode='22023';end if;
  brief:=brief||jsonb_build_object('interestFeatures',feature);
  -- Optional metadata is explicitly limited to known public editorial keys; client validation also rejects invalid dates/costs.
  if jsonb_typeof(raw_brief->'contextFeatures')='object' then
   select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into x from jsonb_each(raw_brief->'contextFeatures') where key in ('cities','startsOn','endsOn','cost');
   brief:=brief||jsonb_build_object('contextFeatures',x);
  end if;
  if jsonb_typeof(raw_brief->'anticipationFeatures')='object' then
   if raw_brief->'anticipationFeatures'->>'sourceUrl' is distinct from url then raise exception 'Anticipation source URL mismatch' using errcode='22023';end if;
   select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into x from jsonb_each(raw_brief->'anticipationFeatures') where key in ('kind','announcedOn','milestoneOn','accessKind','opensOn','closesOn','listingPublishedOn','originalPublication','timezone','evidence','sourceUrl');
   brief:=brief||jsonb_build_object('anticipationFeatures',x);
  end if;
  if candidate_id is null then
   insert into edge_admin_private.editorial_candidates(canonical_url,item,brief,evidence,source_checked_at,actor_id,reason) values(canonical,item,brief,evidence,checked,actor,reason) returning id,revision into candidate_id,rev;
  else
   update edge_admin_private.editorial_candidates set item=item,brief=brief,evidence=evidence,source_checked_at=checked,state='pending',revision=revision+1,updated_at=stamp,actor_id=actor,reason=reason where id=c.id returning revision into rev;
  end if;
  result_state:='pending';
 elsif p_action='editorial_approve' then
  if c.state<>'pending' or p->'sourceConfirmed' is distinct from 'true'::jsonb then raise exception 'Pending candidate and explicit source verification required' using errcode='55000';end if;
  if c.source_checked_at<stamp-interval '24 hours' then raise exception 'Source review is stale; restage with current evidence' using errcode='55000';end if;
  record_id:='life-ed-'||c.id::text;
  deadline:=(c.item->>'deadlineDate')::date;
  expiry:=least(c.source_checked_at+interval '48 hours',coalesce(deadline::timestamp at time zone 'UTC',c.source_checked_at+interval '48 hours'));
  if expiry<=stamp then raise exception 'Candidate no longer current' using errcode='55000';end if;
  -- No publication unless the ingest and snapshot include precisely the approved fields.
  run_result:=public.edge_ingest_feed(jsonb_build_object('fetchedAt',stamp,'items',jsonb_build_array(c.item||jsonb_build_object('id',record_id)),'statuses',jsonb_build_array(jsonb_build_object('name','EDGE Life · Fuentes originales','ok',true,'status','Revisión editorial aprobada'))));
  if (run_result->>'items')::integer<>1 or coalesce((run_result->>'duplicate')::boolean,false) then raise exception 'Editorial ingestion failed' using errcode='55000';end if;
  select jsonb_build_object('title',o.title,'value',o.value_text,'description',o.description,'url',o.source_url,'deadlineDate',o.deadline_date,'signal',o.signal,'source',o.source_label,'risk',o.risk) into expected from public.edge_opportunities o where o.id=record_id;
  if expected is distinct from (c.item- 'category' - 'date') then raise exception 'Published fields differ from reviewed fields' using errcode='55000';end if;
  insert into public.edge_editorial_briefs(opportunity_id,status,reviewed_at,expires_at,expected,brief) values(record_id,'approved',c.source_checked_at,expiry,expected,c.brief)
  on conflict(opportunity_id) do update set status='approved',reviewed_at=excluded.reviewed_at,expires_at=excluded.expires_at,expected=excluded.expected,brief=excluded.brief;
  update edge_admin_private.editorial_candidates set state='approved',revision=revision+1,updated_at=stamp,actor_id=actor,reason=reason where id=c.id;
  perform public.edge_publish_mvp_snapshot();
  if not exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x where x->>'id'=record_id) then raise exception 'Approved record missing from snapshot' using errcode='55000';end if;
  perform edge_internal.edge_publish_member_archive();
  result_state:='approved';
 elsif p_action='editorial_reject' then
  if c.state<>'pending' then raise exception 'Only pending candidates can be rejected' using errcode='55000';end if;
  update edge_admin_private.editorial_candidates set state='rejected',revision=revision+1,updated_at=stamp,actor_id=actor,reason=reason where id=c.id;
  result_state:='rejected';
 else
  if c.state<>'approved' then raise exception 'Only approved candidates can be withdrawn' using errcode='55000';end if;
  record_id:='life-ed-'||c.id::text;
  update public.edge_editorial_briefs set status='withdrawn' where opportunity_id=record_id;
  update edge_admin_private.editorial_candidates set state='withdrawn',revision=revision+1,updated_at=stamp,actor_id=actor,reason=reason where id=c.id;
  perform public.edge_publish_mvp_snapshot();
  perform edge_internal.edge_publish_member_archive();
  result_state:='withdrawn';
 end if;
 insert into edge_admin_private.audit(actor_id,action,target,detail) values(actor,p_action,candidate_id::text,jsonb_build_object('state',result_state,'reason',reason,'actorKind',case when actor is null then 'trusted_db_operator' else 'verified_admin' end));
 return jsonb_build_object('ok',true,'id',candidate_id,'state',result_state,'publicId',record_id);
end $$;
revoke all on function edge_admin_private.editorial_command(text,jsonb,uuid) from public,anon,authenticated,service_role;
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
 and (g.last_run_id=o.last_run_id or o.source_id='lifeeditorial')
 left join lateral (
  select jsonb_agg(jsonb_build_object('at',a.observed_at,'value',a.value_text) order by a.observed_at) history
  from (select observed_at,value_text from public.edge_observations where opportunity_id=o.id order by observed_at desc limit 20) a
 ) h on true
 where not exists(select 1 from edge_admin_private.moderation m where m.opportunity_id=o.id and m.hidden) and (o.source_id<>'wbprocurement' or (o.procurement_current and o.deadline_date>(now() at time zone 'UTC')::date and o.last_seen_at>=now()-interval '48 hours')) and (o.source_id<>'indep' or (o.deadline_date>(now() at time zone 'America/Mexico_City')::date and o.last_seen_at>=now()-interval '48 hours')) and (o.source_id<>'lifeeditorial' or ((o.deadline_date is null or o.deadline_date>(now() at time zone 'UTC')::date) and o.last_seen_at>=now()-interval '48 hours')) and (o.source_id<>'lifeeditorial' or exists(select 1 from public.edge_editorial_briefs b where b.opportunity_id=o.id and b.status='approved' and b.reviewed_at<=now() and b.expires_at>now() and b.expected=jsonb_build_object('title',o.title,'value',o.value_text,'description',o.description,'url',o.source_url,'deadlineDate',o.deadline_date,'signal',o.signal,'source',o.source_label,'risk',o.risk))) and o.last_seen_at >= now()-case when o.source_id='worldbank' then interval '14 days' else interval '7 days' end
 order by (case when exists(select 1 from public.edge_editorial_briefs b where b.opportunity_id=o.id and b.status='approved' and b.expires_at>now()) then 0 else 1 end),o.category,o.id limit 500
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
 and (source_id<>'lifeeditorial' or exists(select 1 from public.edge_editorial_briefs b where b.opportunity_id=edge_opportunities.id and b.status='approved')) and not exists(select 1 from edge_admin_private.moderation m where m.opportunity_id=edge_opportunities.id and m.hidden) and last_seen_at>=now()-interval '30 days' order by last_seen_at desc,id limit 200) o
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
 if p_action in ('editorial_stage','editorial_approve','editorial_reject','editorial_withdraw') then return edge_admin_private.editorial_command(p_action,p_payload,uid);end if;
 if p_action='dashboard' then
  return jsonb_build_object(
  'generatedAt',now(),'editorial',edge_admin_private.editorial_queue(),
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
