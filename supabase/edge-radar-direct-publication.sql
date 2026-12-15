-- Use only with the private EDGE operator role. Keep manual withdrawal, moderation and audit.
select pg_advisory_xact_lock(749321,1);
CREATE OR REPLACE FUNCTION edge_admin_private.editorial_command(p_action text, p jsonb, actor uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $function$
#variable_conflict use_variable
declare
 c edge_admin_private.editorial_candidates%rowtype; raw_item jsonb; raw_brief jsonb;
 item jsonb; brief jsonb; expected jsonb; feature jsonb; meta jsonb;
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
   select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into meta from jsonb_each(raw_brief->'contextFeatures') where key in ('cities','country','accessCountries','startsOn','endsOn','cost','publicVenue');
   -- Neighborhood names are descriptive public geography, not user location or exact residential addresses.
   if jsonb_typeof(raw_brief->'contextFeatures'->'localArea')='object' then
    if (raw_brief#>>'{contextFeatures,localArea,city}')=any(array['cdmx','puebla','guadalajara','monterrey','merida','queretaro','tijuana','cancun','leon','morelia','madrid','barcelona','san-francisco'])
    and (raw_brief->'contextFeatures'->'cities') ? (raw_brief#>>'{contextFeatures,localArea,city}')
    and (raw_brief#>>'{contextFeatures,localArea,label}') ~ '^[[:alpha:]][[:alpha:] .-]{2,79}$'
    then meta:=meta||jsonb_build_object('localArea',jsonb_build_object('city',raw_brief#>>'{contextFeatures,localArea,city}','label',raw_brief#>>'{contextFeatures,localArea,label}'));
    end if;
   end if;
   brief:=brief||jsonb_build_object('contextFeatures',meta);
  end if;
  if jsonb_typeof(raw_brief->'anticipationFeatures')='object' then
   if raw_brief->'anticipationFeatures'->>'sourceUrl' is distinct from url then raise exception 'Anticipation source URL mismatch' using errcode='22023';end if;
   select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into meta from jsonb_each(raw_brief->'anticipationFeatures') where key in ('kind','announcedOn','milestoneOn','accessKind','opensOn','closesOn','listingPublishedOn','originalPublication','timezone','evidence','sourceUrl');
   brief:=brief||jsonb_build_object('anticipationFeatures',meta);
  end if;
  if candidate_id is null then
   insert into edge_admin_private.editorial_candidates(canonical_url,item,brief,evidence,source_checked_at,actor_id,reason) values(canonical,item,brief,evidence,checked,actor,reason) returning id,revision into candidate_id,rev;
  else
   update edge_admin_private.editorial_candidates set item=item,brief=brief,evidence=evidence,source_checked_at=checked,state='pending',revision=revision+1,updated_at=stamp,actor_id=actor,reason=reason where id=c.id returning revision into rev;
  end if;
  result_state:='pending';
 elsif p_action='editorial_approve' then
  if actor is null and p->>'mode'='radar' then
   if c.state <> 'pending' or c.source_checked_at <= stamp - interval '48 hours' then raise exception 'Inactive radar entry' using errcode='55000';end if;
   if c.brief->>'basis' like 'BORRADOR AUTOMÁTICO:%' then
    c.brief:=c.brief||jsonb_build_object('headline',c.item->>'title','summary',c.item->>'description','basis','Referencia de directorio. Consulta la fuente para confirmar actividad y acceso.','whyOpportunity','Localiza el espacio en el directorio y consulta sus datos antes de planear la visita.','cta','Ver directorio','steps',jsonb_build_array('Consulta la ficha del directorio.','Confirma horarios y acceso con el establecimiento antes de ir.'),'audience','Personas que buscan espacios culturales en la zona.');
   end if;
  else
   if c.brief->>'basis' like 'BORRADOR AUTOMÁTICO:%' then raise exception 'Directory entry' using errcode='55000';end if;
  if c.state<>'pending' or p->'sourceConfirmed' is distinct from 'true'::jsonb then raise exception 'Pending candidate and explicit source verification required' using errcode='55000';end if;
  if c.source_checked_at<stamp-interval '24 hours' then raise exception 'Source review is stale; restage with current evidence' using errcode='55000';end if;
  end if;
  record_id:='life-ed-'||c.id::text;
  deadline:=(c.item->>'deadlineDate')::date;
  expiry:=least(c.source_checked_at+interval '48 hours',coalesce(deadline::timestamp at time zone 'UTC',c.source_checked_at+interval '48 hours'));
  if expiry<=stamp then raise exception 'Candidate no longer current' using errcode='55000';end if;
  -- No publication unless the ingest and snapshot include precisely the approved fields.
  run_result:=public.edge_ingest_feed(jsonb_build_object('fetchedAt',stamp,'items',jsonb_build_array(c.item||jsonb_build_object('id',record_id)),'statuses',jsonb_build_array(jsonb_build_object('name','EDGE Life · Fuentes originales','ok',true,'status','Ficha publicada'))));
  if (run_result->>'items')::integer<>1 or coalesce((run_result->>'duplicate')::boolean,false) then raise exception 'Editorial ingestion failed' using errcode='55000';end if;
  select jsonb_build_object('title',o.title,'value',o.value_text,'description',o.description,'url',o.source_url,'deadlineDate',o.deadline_date,'signal',o.signal,'source',o.source_label,'risk',o.risk) into expected from public.edge_opportunities o where o.id=record_id;
  if expected is distinct from (c.item- 'category' - 'date') then raise exception 'Published fields differ from reviewed fields' using errcode='55000';end if;
  insert into public.edge_editorial_briefs(opportunity_id,status,reviewed_at,expires_at,expected,brief) values(record_id,'approved',c.source_checked_at,expiry,expected,c.brief)
  on conflict(opportunity_id) do update set status='approved',reviewed_at=excluded.reviewed_at,expires_at=excluded.expires_at,expected=excluded.expected,brief=excluded.brief;
  update edge_admin_private.editorial_candidates set state='approved',brief=c.brief,revision=revision+1,updated_at=stamp,actor_id=actor,reason=reason where id=c.id;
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
end $function$;
CREATE OR REPLACE FUNCTION edge_admin_private.editorial_stage_research(p jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $function$
declare canonical text; existing uuid; normalized jsonb; staged jsonb;
begin
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>47000 then raise exception 'Invalid research candidate' using errcode='22023';end if;
 perform pg_advisory_xact_lock(749321,1);
 canonical:=edge_admin_private.editorial_canonical_url(p->'item'->>'url');
 select id into existing from edge_admin_private.editorial_candidates where canonical_url=canonical;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'id',existing);end if;
 if exists(select 1 from public.edge_opportunities o where o.source_url is not null and edge_admin_private.editorial_canonical_url(o.source_url)=canonical) then return jsonb_build_object('ok',true,'duplicate',true);end if;
 if (select count(*) from edge_admin_private.editorial_candidates where (created_at at time zone 'America/Mexico_City')::date=(now() at time zone 'America/Mexico_City')::date)>=120 then return jsonb_build_object('ok',false,'limitReached',true,'reason','daily_capacity');end if;
 normalized:=jsonb_build_object('confirm',true,'reason','Radar EDGE: alta automática','sourceCheckedAt',p->'sourceCheckedAt','item',p->'item','brief',p->'brief','evidence',p->'evidence');
 staged:=edge_admin_private.editorial_command('editorial_stage',normalized,null);
 return edge_admin_private.editorial_command('editorial_approve',jsonb_build_object('id',staged->>'id','revision',1,'mode','radar','confirm',true,'reason','Publicación automática del radar'),null);
end $function$;

-- Publish existing current entries once. Never reopen rejected or withdrawn records.
do $batch$
declare r record;
begin
 for r in select id,revision from edge_admin_private.editorial_candidates where state='pending' and source_checked_at>clock_timestamp()-interval '48 hours' and ((item->>'deadlineDate') is null or (item->>'deadlineDate')::date> (now() at time zone 'UTC')::date) order by created_at loop
  perform edge_admin_private.editorial_command('editorial_approve',jsonb_build_object('id',r.id,'revision',r.revision,'mode','radar','confirm',true,'reason','Publicación automática del radar'),null);
 end loop;
end $batch$;
