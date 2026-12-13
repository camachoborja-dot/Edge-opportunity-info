-- Transactional fixtures only. Nothing is committed. No actual user or trial is created.
begin;
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at)
values ('eeeeeeee-0000-4000-8000-000000000081','edge-admin-test-a@example.invalid','authenticated','authenticated',now(),now(),now()),
 ('eeeeeeee-0000-4000-8000-000000000082','edge-admin-test-b@example.invalid','authenticated','authenticated',now(),now(),now());
insert into auth.sessions(id,user_id,created_at,updated_at,aal,not_after) values
 ('eeeeeeee-0000-4000-8000-000000000091','eeeeeeee-0000-4000-8000-000000000081',now(),now(),'aal2',now()+interval '1 day'),
 ('eeeeeeee-0000-4000-8000-000000000092','eeeeeeee-0000-4000-8000-000000000082',now(),now(),'aal2',now()+interval '1 day');
insert into edge_admin_private.admins(user_id) values('eeeeeeee-0000-4000-8000-000000000081');
select set_config('edge.test_record',(select payload#>>'{items,0,id}' from public.edge_mvp_snapshot where id=1),true);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000082","role":"authenticated","session_id":"eeeeeeee-0000-4000-8000-000000000092","aal":"aal2","is_anonymous":false,"user_metadata":{"admin":true}}',true);
do $$ begin
 begin perform public.edge_admin_action('dashboard');raise exception 'Non-admin access allowed';exception when insufficient_privilege then null;end;
 if has_table_privilege('authenticated','edge_admin_private.admins','INSERT,UPDATE,DELETE') then raise exception 'Self promotion allowed';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000081","role":"authenticated","session_id":"eeeeeeee-0000-4000-8000-000000000091","aal":"aal1","is_anonymous":false}',true);
do $$ begin
 if public.edge_admin_action('access')->>'mfaVerified'<>'false' then raise exception 'MFA check incorrect';end if;
 begin perform public.edge_admin_action('dashboard');raise exception 'Admin data exposed without MFA';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000081","role":"authenticated","session_id":"eeeeeeee-0000-4000-8000-000000000099","aal":"aal2","is_anonymous":false}',true);
do $$ begin
 begin perform public.edge_admin_action('access');raise exception 'Missing session accepted';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000081","role":"authenticated","session_id":"eeeeeeee-0000-4000-8000-000000000091","aal":"aal2","is_anonymous":false}',true);
do $$
declare d jsonb;r jsonb; k text:=current_setting('edge.test_record'); archive_before integer;
begin
 d:=public.edge_admin_action('dashboard');archive_before:=(d->'metrics'->>'archive')::int;
 if d->'metrics'->>'billingEnabled'<>'false' or (d->'metrics'->>'stored')::int<1 then raise exception 'Invalid dashboard';end if;
 begin perform public.edge_admin_action('moderate',jsonb_build_object('id',k,'hidden',true,'reason','fixture'));raise exception 'Confirmation missing';exception when invalid_parameter_value then null;end;
 r:=public.edge_admin_action('moderate',jsonb_build_object('id',k,'hidden',true,'confirm',true,'reason','rollback fixture'));
 if r->>'changed'<>'true' or exists(select 1 from public.edge_mvp_snapshot cross join lateral jsonb_array_elements(payload->'items') x where x->>'id'=k) then raise exception 'Hidden record still public';end if;
 d:=public.edge_admin_action('dashboard');if (d->'metrics'->>'archive')::int<>archive_before-1 then raise exception 'Hidden record still in archive';end if;
 r:=public.edge_admin_action('moderate',jsonb_build_object('id',k,'hidden',false,'confirm',true,'reason','rollback fixture'));
 if not exists(select 1 from public.edge_mvp_snapshot cross join lateral jsonb_array_elements(payload->'items') x where x->>'id'=k) then raise exception 'Restore failed';end if;
 d:=public.edge_admin_action('dashboard');if (d->'metrics'->>'archive')::int<>archive_before then raise exception 'Archive restore failed';end if;
 perform public.edge_admin_action('source_set','{"id":"worldbank","enabled":false,"confirm":true,"reason":"rollback fixture"}');
 d:=public.edge_admin_action('dashboard');
 if not exists(select 1 from jsonb_array_elements(d->'sources') x where x->>'id'='worldbank' and x->>'enabled'='false' and x->>'jobActive'='false') then raise exception 'Pause failed';end if;
 perform public.edge_admin_action('source_set','{"id":"worldbank","enabled":true,"confirm":true,"reason":"rollback fixture"}');
 perform public.edge_admin_action('pilot_access','{"userId":"eeeeeeee-0000-4000-8000-000000000082","days":7,"confirm":true,"reason":"rollback fixture"}');
 d:=public.edge_admin_action('dashboard');
 if not exists(select 1 from jsonb_array_elements(d->'users') x where x->>'id'='eeeeeeee-0000-4000-8000-000000000082' and x->>'premium'='true' and x->>'status'='trialing') then raise exception 'Pilot grant failed';end if;
 perform public.edge_admin_action('pilot_revoke','{"userId":"eeeeeeee-0000-4000-8000-000000000082","confirm":true,"reason":"rollback fixture"}');
 d:=public.edge_admin_action('dashboard');
 if not exists(select 1 from jsonb_array_elements(d->'users') x where x->>'id'='eeeeeeee-0000-4000-8000-000000000082' and x->>'premium'='false' and x->>'status'='canceled') then raise exception 'Pilot revoke failed';end if;
 if jsonb_array_length(d->'audit')<6 then raise exception 'Audit missing';end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('anon','public.edge_admin_action(text,jsonb)','EXECUTE') or has_table_privilege('authenticated','edge_admin_private.audit','INSERT,UPDATE,DELETE') then raise exception 'Unsafe grant';end if;
end $$;
select 'EDGE Admin authorization and reversible controls verified; rollback follows' as result;
rollback;