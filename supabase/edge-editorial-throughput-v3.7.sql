-- EDGE 3.7 throughput target. Capacity is not a publication guarantee. Preserve manual review and source checks.
CREATE OR REPLACE FUNCTION edge_admin_private.editorial_stage_research(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare canonical text; existing uuid; normalized jsonb;
begin
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>47000 then raise exception 'Invalid research candidate' using errcode='22023';end if;
 perform pg_advisory_xact_lock(749321,1);
 canonical:=edge_admin_private.editorial_canonical_url(p->'item'->>'url');
 select id into existing from edge_admin_private.editorial_candidates where canonical_url=canonical;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'id',existing);end if;
 if exists(select 1 from public.edge_opportunities o where o.source_url is not null and edge_admin_private.editorial_canonical_url(o.source_url)=canonical) then return jsonb_build_object('ok',true,'duplicate',true);end if;
 if (select count(*) from edge_admin_private.editorial_candidates where (created_at at time zone 'America/Mexico_City')::date=(now() at time zone 'America/Mexico_City')::date)>=100 then return jsonb_build_object('ok',false,'limitReached',true,'reason','daily_capacity');end if;
 if (select count(*) from edge_admin_private.editorial_candidates where state='pending')>=100 then return jsonb_build_object('ok',false,'limitReached',true,'reason','review_backlog');end if;
 normalized:=jsonb_build_object('confirm',true,'reason','Radar de investigación: candidato privado, pendiente de aprobación','sourceCheckedAt',p->'sourceCheckedAt','item',p->'item','brief',p->'brief','evidence',p->'evidence');
 return edge_admin_private.editorial_command('editorial_stage',normalized,null);
end $function$
;
CREATE OR REPLACE FUNCTION edge_admin_private.editorial_research_plan()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with desks as (select unnest(array['travel','food','culture','sports','nature','wellbeing','pets','family','community','learning','technology','career','business','money','shopping','home','style','assets','mobility','collecting','hobbies','world']) desk),
cities as (select unnest(array['cdmx','guadalajara','monterrey','puebla','queretaro','merida','tijuana','leon','cancun','morelia']) city),
live as (
 select b.opportunity_id,b.brief,b.expires_at,o.source_url,o.title,o.category
 from public.edge_editorial_briefs b join public.edge_opportunities o on o.id=b.opportunity_id
 where b.status='approved' and b.reviewed_at<=now() and b.expires_at>now()
 and o.last_seen_at>=now()-interval '48 hours'
 and not exists(select 1 from edge_admin_private.moderation m where m.opportunity_id=o.id and m.hidden)
 and exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x where x->>'id'=b.opportunity_id)
),
local_counts as (
 select c.city,d.desk,count(distinct l.opportunity_id) live_count
 from cities c cross join desks d
 left join live l on l.brief#>>'{interestFeatures,desk}'=d.desk and l.brief#>>'{interestFeatures,scope}'<>'digital'
 and l.brief#>'{contextFeatures,cities}' ? c.city
 and coalesce(l.brief#>>'{contextFeatures,country}','MX')='MX'
 group by c.city,d.desk
),pending_counts as (
 select c.city,d.desk,count(distinct p.id) pending_count
 from cities c cross join desks d
 left join edge_admin_private.editorial_candidates p on p.state='pending' and p.brief#>>'{interestFeatures,desk}'=d.desk
 and p.brief#>>'{interestFeatures,scope}'<>'digital' and p.brief#>'{contextFeatures,cities}' ? c.city
 group by c.city,d.desk
),
cells as(select a.city,a.desk,a.live_count,p.pending_count from local_counts a join pending_counts p using(city,desk)),
renewals as(select opportunity_id,title,source_url,expires_at,brief#>>'{interestFeatures,desk}' desk from live where expires_at<=now()+interval '24 hours' order by expires_at limit 40)
select jsonb_build_object('generatedAt',now(),
 'dailyLimit',100,'pendingLimit',100,'dailyNewPublicationTarget',50,
 'firstApprovalsToday',(select count(*) from (select target,min(created_at) first_approved_at from edge_admin_private.audit where action='editorial_approve' group by target) a where (a.first_approved_at at time zone 'America/Mexico_City')::date=(now() at time zone 'America/Mexico_City')::date),
 'approvalActionsToday',(select count(*) from edge_admin_private.audit where action='editorial_approve' and (created_at at time zone 'America/Mexico_City')::date=(now() at time zone 'America/Mexico_City')::date),
 'createdToday',(select count(*) from edge_admin_private.editorial_candidates where (created_at at time zone 'America/Mexico_City')::date=(now() at time zone 'America/Mexico_City')::date),
 'pending',(select count(*) from edge_admin_private.editorial_candidates where state='pending'),
 'live',(select count(*) from live),
 'deskCoverage',(select count(distinct brief#>>'{interestFeatures,desk}') from live),
 'localCells',(select count(*) from cells),
 'localCellsCovered',(select count(*) from cells where live_count>0),
 'cells',(select jsonb_agg(jsonb_build_object('city',city,'desk',desk,'live',live_count,'pending',pending_count) order by live_count,pending_count,city,desk) from cells),
 'renewals',coalesce((select jsonb_agg(jsonb_build_object('id',opportunity_id,'title',title,'url',source_url,'expiresAt',expires_at,'desk',desk) order by expires_at) from renewals),'[]'::jsonb));
$function$
;
