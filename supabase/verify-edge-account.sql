-- Rollback-only isolation test. No real account, password, email or session is created.
begin;
do $$
begin
 if exists(select 1 from auth.users where id in ('eeeeeeee-0000-4000-8000-000000000001','eeeeeeee-0000-4000-8000-000000000002')) then raise exception 'Fixture collision';end if;
 if not exists(select 1 from public.edge_mvp_snapshot where jsonb_array_length(payload->'items')>0) then raise exception 'No published record for test';end if;
end $$;
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at)
values ('eeeeeeee-0000-4000-8000-000000000001','edge-rls-test-a@example.invalid','authenticated','authenticated',now(),now(),now()),
 ('eeeeeeee-0000-4000-8000-000000000002','edge-rls-test-b@example.invalid','authenticated','authenticated',now(),now(),now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}',true);
insert into public.edge_preferences(user_id,categories) values(auth.uid(),array['Markets']);
insert into public.edge_radars(user_id,category,query) values(auth.uid(),'Markets','EDGE fixture A');
insert into public.edge_saved(user_id,opportunity_id) select auth.uid(),payload#>>'{items,0,id}' from public.edge_mvp_snapshot limit 1;
do $$ begin
 if (select count(*) from public.edge_preferences)<>1 or (select count(*) from public.edge_radars)<>1 or (select count(*) from public.edge_saved)<>1 then raise exception 'Owner cannot read own data'; end if;
 begin insert into public.edge_preferences(user_id,categories) values(auth.uid(),array['invalid']);
 raise exception 'Invalid categories accepted'; exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}',true);
do $$ begin
 if exists(select 1 from public.edge_preferences) or exists(select 1 from public.edge_radars) or exists(select 1 from public.edge_saved) then raise exception 'Cross-account read permitted';end if;
 update public.edge_preferences set categories=array['Career'] where user_id='eeeeeeee-0000-4000-8000-000000000001';
 if found then raise exception 'Cross-account update permitted';end if;
 delete from public.edge_radars where user_id='eeeeeeee-0000-4000-8000-000000000001';
 if found then raise exception 'Cross-account delete permitted';end if;
 begin insert into public.edge_radars(user_id,category,query) values('eeeeeeee-0000-4000-8000-000000000001','Career','wrong owner');
 raise exception 'Cross-account insert permitted'; exception when insufficient_privilege then null;end;
end $$;
insert into public.edge_preferences(user_id,categories) values(auth.uid(),array['Career']);
insert into public.edge_radars(user_id,category,query) values(auth.uid(),'Career','EDGE fixture B');
insert into public.edge_saved(user_id,opportunity_id) select auth.uid(),payload#>>'{items,0,id}' from public.edge_mvp_snapshot limit 1;
do $$ begin
 if (select count(*) from public.edge_preferences)<>1 or (select count(*) from public.edge_radars)<>1 or (select count(*) from public.edge_saved)<>1 then raise exception 'Second owner isolation failed';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":true}',true);
do $$ begin
 if exists(select 1 from public.edge_preferences) or exists(select 1 from public.edge_radars) or exists(select 1 from public.edge_saved) then raise exception 'Anonymous sign-in can read private data';end if;
end $$;
reset role;
set local role anon;
do $$ begin
 if has_table_privilege('anon','public.edge_preferences','SELECT') or has_table_privilege('anon','public.edge_radars','SELECT') or has_table_privilege('anon','public.edge_saved','SELECT') then raise exception 'Anonymous grants too broad'; end if;
end $$;
reset role;
select 'EDGE Account isolation tests passed; rollback follows' result;
rollback;