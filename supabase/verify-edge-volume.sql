begin;
do $$
declare original edge_admin_private.editorial_candidates%rowtype; p jsonb; out jsonb;
begin
 select * into original from edge_admin_private.editorial_candidates where state='pending' limit 1;
 if original.id is null then raise exception 'Need rollback fixture base';end if;
 p:=jsonb_build_object('item',jsonb_set(original.item,'{url}','"https://example.invalid/edge-cap-test"'),'brief',original.brief,'evidence',original.evidence,'sourceCheckedAt',now());
 insert into edge_admin_private.editorial_candidates(canonical_url,state,item,brief,evidence,source_checked_at,reason)
 select 'https://example.invalid/edge-volume-'||n,'rejected',original.item,original.brief,original.evidence,now(),'Rollback capacity fixture'
 from generate_series(1,48)n;
 out:=edge_admin_private.editorial_stage_research(p);
 if out->>'reason' is distinct from 'daily_capacity' then raise exception 'Daily capacity not enforced';end if;
 delete from edge_admin_private.editorial_candidates where canonical_url like 'https://example.invalid/edge-volume-%';
 insert into edge_admin_private.editorial_candidates(canonical_url,state,item,brief,evidence,source_checked_at,reason,created_at)
 select 'https://example.invalid/edge-backlog-'||n,'pending',original.item,original.brief,original.evidence,now()-interval '2 days','Rollback backlog fixture',now()-interval '2 days'
 from generate_series(1,96)n;
 out:=edge_admin_private.editorial_stage_research(p);
 if out->>'reason' is distinct from 'review_backlog' then raise exception 'Backlog not enforced';end if;
 out:=edge_admin_private.editorial_stage_research(jsonb_build_object('item',original.item));
 if out->>'duplicate' is distinct from 'true' then raise exception 'Duplicate check not preserved';end if;
 if has_function_privilege('authenticated','edge_admin_private.editorial_research_plan()','EXECUTE') or has_function_privilege('anon','edge_admin_private.editorial_stage_research(jsonb)','EXECUTE') then raise exception 'Unsafe access';end if;
end $$;
select 'Daily capacity, backlog, duplicates, private grants verified' result;
rollback;