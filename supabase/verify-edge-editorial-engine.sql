-- Rollback-only synthetic test accounts; no permanent users or records.
begin;
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at) values
 ('eeeeeeee-0000-4000-8000-000000000301','edge-editorial-admin@example.invalid','authenticated','authenticated',now(),now(),now()),
 ('eeeeeeee-0000-4000-8000-000000000302','edge-editorial-reader@example.invalid','authenticated','authenticated',now(),now(),now());
insert into auth.sessions(id,user_id,created_at,updated_at,aal,not_after) values
 ('eeeeeeee-0000-4000-8000-000000000311','eeeeeeee-0000-4000-8000-000000000301',now(),now(),'aal2',now()+interval '1 day'),
 ('eeeeeeee-0000-4000-8000-000000000312','eeeeeeee-0000-4000-8000-000000000302',now(),now(),'aal2',now()+interval '1 day');
insert into edge_admin_private.admins(user_id) values('eeeeeeee-0000-4000-8000-000000000301');
select set_config('edge.test_payload',jsonb_build_object('confirm',true,'reason','Rollback editorial test','sourceCheckedAt',now(),
 'item',jsonb_build_object('category','Access','signal','EVENT','title','Synthetic editorial fixture','value','Fixture only','description','Rollback fixture not real','source','Fixture editorial provider','url','https://example.invalid/editorial-fixture','risk','Fixture only'),
 'brief',jsonb_build_object('version','1.0','economicEvidence','not_verified','headline','Synthetic headline','summary','Synthetic summary','whyOpportunity','Synthetic rationale','audience','Synthetic audience','advantages',jsonb_build_array('Fixture advantage'),'risks',jsonb_build_array('Fixture risk'),'unknowns',jsonb_build_array('Fixture unknown'),'steps',jsonb_build_array('Fixture next step'),'cta','Review source','basis','Fixture only, do not publish','interestFeatures',jsonb_build_object('desk','culture','type','experience','scope','local','topics',jsonb_build_array('jazz'))),
 'evidence','Fixture evidence, only for this transaction')::text,true);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000302","role":"authenticated","session_id":"eeeeeeee-0000-4000-8000-000000000312","aal":"aal2","is_anonymous":false}',true);
do $$ begin
 begin perform public.edge_admin_action('editorial_stage',current_setting('edge.test_payload')::jsonb);raise exception 'Non-admin stage allowed';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000301","role":"authenticated","session_id":"eeeeeeee-0000-4000-8000-000000000311","aal":"aal1","is_anonymous":false}',true);
do $$ begin
 begin perform public.edge_admin_action('editorial_stage',current_setting('edge.test_payload')::jsonb);raise exception 'No MFA allowed';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000301","role":"authenticated","session_id":"eeeeeeee-0000-4000-8000-000000000311","aal":"aal2","is_anonymous":false}',true);
do $$
declare p jsonb:=current_setting('edge.test_payload')::jsonb; r jsonb; a jsonb; id text; rec text; n int;
begin
 r:=public.edge_admin_action('editorial_stage',p);
 id:=r->>'id';rec:='life-ed-'||id;
 a:=jsonb_build_object('id',id,'revision',1,'confirm',true,'reason','Rollback approval','sourceConfirmed',true);
 if r->>'state'<>'pending' or exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x where x->>'id'=rec) then raise exception 'Draft exposed';end if;
 begin perform public.edge_admin_action('editorial_stage',jsonb_set(p,'{item,url}','"https://example.invalid/editorial-fixture?utm_source=x#fragment"'));raise exception 'Duplicate accepted';exception when unique_violation then null;end;
 begin perform public.edge_admin_action('editorial_approve',a-'sourceConfirmed');raise exception 'Unconfirmed source approved';exception when object_not_in_prerequisite_state then null;end;
 begin perform public.edge_admin_action('editorial_approve',jsonb_set(a,'{revision}','99'));raise exception 'Wrong revision accepted';exception when object_not_in_prerequisite_state then null;end;
 r:=public.edge_admin_action('editorial_approve',a);
 if r->>'state'<>'approved' or not exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x where x->>'id'=rec) or not exists(select 1 from public.edge_editorial_briefs where opportunity_id=rec) then raise exception 'Approval failed';end if;
 -- Independent record from same provider remains visible.
 r:=public.edge_admin_action('editorial_stage',jsonb_set(p,'{item,url}','"https://example.invalid/editorial-fixture-2"'));
 perform public.edge_admin_action('editorial_approve',a||jsonb_build_object('id',r->>'id'));
 if not exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x where x->>'id'=rec) then raise exception 'Provider sibling disappeared';end if;
 r:=public.edge_admin_action('editorial_withdraw',a||jsonb_build_object('revision',2));
 if r->>'state'<>'withdrawn' or exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x where x->>'id'=rec) or exists(select 1 from public.edge_editorial_briefs where opportunity_id=rec) then raise exception 'Withdrawal failed';end if;
 -- Re-stage same identity after withdrawal; historical record ID preserved.
 r:=public.edge_admin_action('editorial_stage',p||jsonb_build_object('id',id,'revision',3));
 if r->>'state'<>'pending' then raise exception 'Restage failed';end if;
 r:=public.edge_admin_action('editorial_reject',a||jsonb_build_object('revision',4));
 if r->>'state'<>'rejected' then raise exception 'Rejection failed';end if;
 n:=(public.edge_admin_action('dashboard')->'editorial'->'counts'->>'rejected')::int;
 if n<1 then raise exception 'Dashboard count failed';end if;
end $$;
reset role;
do $$ begin
 if has_table_privilege('authenticated','edge_admin_private.editorial_candidates','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('authenticated','edge_admin_private.editorial_command(text,jsonb,uuid)','EXECUTE') or has_function_privilege('anon','public.edge_admin_action(text,jsonb)','EXECUTE') then raise exception 'Unsafe direct grant';end if;
end $$;
select 'Editorial MFA, private drafts, deduplication, revision, approval, same-source retention, withdrawal, restage and reject passed' result;
rollback;