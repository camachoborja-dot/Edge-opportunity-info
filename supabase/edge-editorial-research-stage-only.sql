create function edge_admin_private.editorial_stage_research(p jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare canonical text; existing uuid; normalized jsonb;
begin
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>47000 then raise exception 'Invalid research candidate' using errcode='22023';end if;
 perform pg_advisory_xact_lock(749321,1);
 canonical:=edge_admin_private.editorial_canonical_url(p->'item'->>'url');
 select id into existing from edge_admin_private.editorial_candidates where canonical_url=canonical;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'id',existing);end if;
 if exists(select 1 from public.edge_opportunities o where o.source_url is not null and edge_admin_private.editorial_canonical_url(o.source_url)=canonical) then return jsonb_build_object('ok',true,'duplicate',true);end if;
 if (select count(*) from edge_admin_private.editorial_candidates where (created_at at time zone 'America/Mexico_City')::date=(now() at time zone 'America/Mexico_City')::date)>=12 then return jsonb_build_object('ok',false,'limitReached',true);end if;
 normalized:=jsonb_build_object('confirm',true,'reason','Radar de investigación: candidato privado, pendiente de aprobación','sourceCheckedAt',p->'sourceCheckedAt','item',p->'item','brief',p->'brief','evidence',p->'evidence');
 return edge_admin_private.editorial_command('editorial_stage',normalized,null);
end $$;
revoke all on function edge_admin_private.editorial_stage_research(jsonb) from public,anon,authenticated,service_role;