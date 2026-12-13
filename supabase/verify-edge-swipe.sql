begin;
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at) values
 ('eeeeeeee-0000-4000-8000-000000000111','edge-swipe-a@example.invalid','authenticated','authenticated',now(),now(),now()),
 ('eeeeeeee-0000-4000-8000-000000000112','edge-swipe-b@example.invalid','authenticated','authenticated',now(),now(),now());
select set_config('edge.swipe_test_id',(select x->>'id' from public.edge_mvp_snapshot cross join lateral jsonb_array_elements(payload->'items') x where x->>'category'='Markets' limit 1),true);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000111","role":"authenticated","is_anonymous":false}',true);
insert into public.edge_swipes(user_id,opportunity_id,category,decision) values(auth.uid(),current_setting('edge.swipe_test_id'),'Markets','like');
insert into public.edge_swipes(user_id,opportunity_id,category,decision) values(auth.uid(),current_setting('edge.swipe_test_id'),'Markets','pass') on conflict(user_id,opportunity_id) do update set decision=excluded.decision,decided_at=now();
do $$ begin
 if (select count(*) from public.edge_swipes)<>1 or (select decision from public.edge_swipes)<>'pass' then raise exception 'Upsert failed';end if;
 begin update public.edge_swipes set category='Career';raise exception 'False category allowed';exception when insufficient_privilege then null;end;
 begin update public.edge_swipes set decision='invalid';raise exception 'Invalid decision allowed';exception when check_violation then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000112","role":"authenticated","is_anonymous":false}',true);
do $$ begin
 if exists(select 1 from public.edge_swipes) then raise exception 'Other user feedback exposed';end if;
 update public.edge_swipes set decision='like';if found then raise exception 'Cross-user update';end if;
 delete from public.edge_swipes;if found then raise exception 'Cross-user delete';end if;
 begin insert into public.edge_swipes(user_id,opportunity_id,category,decision) values('eeeeeeee-0000-4000-8000-000000000111',current_setting('edge.swipe_test_id'),'Markets','like');raise exception 'Cross-user insert';exception when insufficient_privilege then null;end;
end $$;
insert into public.edge_swipes(user_id,opportunity_id,category,decision) values(auth.uid(),current_setting('edge.swipe_test_id'),'Markets','like');
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000111","role":"authenticated","is_anonymous":true}',true);
do $$ begin if exists(select 1 from public.edge_swipes) then raise exception 'Anonymous session sees feedback';end if;end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000111","role":"authenticated","is_anonymous":false}',true);
delete from public.edge_swipes where opportunity_id=current_setting('edge.swipe_test_id');
do $$ begin if exists(select 1 from public.edge_swipes) then raise exception 'Undo failed';end if;end $$;
reset role;
do $$ begin if (select count(*) from public.edge_swipes where user_id='eeeeeeee-0000-4000-8000-000000000112')<>1 or has_table_privilege('anon','public.edge_swipes','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Isolation failed';end if;end $$;
select 'Swipe RLS, validation, update and undo verified' result;
rollback;