begin;
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at) values
 ('eeeeeeee-0000-4000-8000-000000000141','edge-context-a@example.invalid','authenticated','authenticated',now(),now(),now()),
 ('eeeeeeee-0000-4000-8000-000000000142','edge-context-b@example.invalid','authenticated','authenticated',now(),now(),now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000141","role":"authenticated","is_anonymous":false}',true);
insert into public.edge_context_preferences(user_id,city,mode,budget,use_time) values(auth.uid(),'cdmx','weekend','500',true);
insert into public.edge_context_preferences(user_id,city,mode,budget,use_time) values(auth.uid(),'puebla','today','free',false)
on conflict(user_id) do update set city=excluded.city,mode=excluded.mode,budget=excluded.budget,use_time=excluded.use_time;
do $$ begin
 if (select city from public.edge_context_preferences)<>'puebla' then raise exception 'Own context update failed';end if;
 begin update public.edge_context_preferences set city='street address';raise exception 'Unexpected city accepted';exception when check_violation then null;end;
 begin update public.edge_context_preferences set budget='salary';raise exception 'Unexpected budget accepted';exception when check_violation then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000142","role":"authenticated","is_anonymous":false}',true);
do $$ begin
 if exists(select 1 from public.edge_context_preferences) then raise exception 'Context exposed across accounts';end if;
 update public.edge_context_preferences set mode='learn';if found then raise exception 'Cross-account update';end if;
 begin insert into public.edge_context_preferences(user_id,city) values('eeeeeeee-0000-4000-8000-000000000141','cdmx');raise exception 'Cross-account write';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000141","role":"authenticated","is_anonymous":true}',true);
do $$ begin if exists(select 1 from public.edge_context_preferences) then raise exception 'Anonymous user can read';end if;end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000141","role":"authenticated","is_anonymous":false}',true);
delete from public.edge_context_preferences;
do $$ begin if exists(select 1 from public.edge_context_preferences) then raise exception 'Reset failed';end if;end $$;
reset role;
do $$ begin if has_table_privilege('anon','public.edge_context_preferences','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Anon grant';end if;end $$;
select 'Context owner isolation, validation, reset and guest restrictions passed' result;
rollback;