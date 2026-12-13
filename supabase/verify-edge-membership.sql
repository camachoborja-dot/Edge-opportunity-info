begin;
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at)
values ('eeeeeeee-0000-4000-8000-000000000071','edge-member-test-a@example.invalid','authenticated','authenticated',now(),now(),now()),
 ('eeeeeeee-0000-4000-8000-000000000072','edge-member-test-b@example.invalid','authenticated','authenticated',now(),now(),now()),
 ('eeeeeeee-0000-4000-8000-000000000073','edge-member-test-c@example.invalid','authenticated','authenticated',now(),now(),now()),
 ('eeeeeeee-0000-4000-8000-000000000074','edge-member-test-d@example.invalid','authenticated','authenticated',now(),now(),now());
insert into public.edge_memberships(user_id,plan_id,status,period_start,period_end) values
 ('eeeeeeee-0000-4000-8000-000000000072','member','active',now()-interval '1 day',now()+interval '1 day'),
 ('eeeeeeee-0000-4000-8000-000000000073','member','active',now()-interval '2 days',now()-interval '1 day'),
 ('eeeeeeee-0000-4000-8000-000000000074','member','canceled',now()-interval '1 day',now()+interval '1 day');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000071","role":"authenticated","is_anonymous":false}',true);
do $$ begin
 if public.edge_has_member_access() or public.edge_membership_status()->>'plan'<>'free' or exists(select payload from public.edge_member_archive) then raise exception 'Free member can see premium archive'; end if;
 if (select count(*) from public.edge_memberships)<>0 then raise exception 'Cross-account read permitted';end if;
 if has_table_privilege('authenticated','public.edge_memberships','INSERT,UPDATE,DELETE') then raise exception 'Client can change entitlement';end if;
end $$;
insert into public.edge_membership_interest(user_id) values(auth.uid());
do $$ begin
 if public.edge_membership_status()->>'interested'<>'true' or public.edge_has_member_access() then raise exception 'Interest changes entitlement';end if;
 begin insert into public.edge_membership_interest(user_id) values('eeeeeeee-0000-4000-8000-000000000072');raise exception 'Cross-user interest allowed';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000072","role":"authenticated","is_anonymous":false}',true);
do $$ begin
 if not public.edge_has_member_access() or public.edge_membership_status()->>'plan'<>'member' or not exists(select payload from public.edge_member_archive) then raise exception 'Active member cannot read archive';end if;
 if (select count(*) from public.edge_memberships)<>1 or exists(select 1 from public.edge_membership_interest) then raise exception 'Member isolation failed';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000073","role":"authenticated","is_anonymous":false}',true);
do $$ begin if public.edge_has_member_access() or exists(select payload from public.edge_member_archive) then raise exception 'Expired access permitted';end if;end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000074","role":"authenticated","is_anonymous":false}',true);
do $$ begin if public.edge_has_member_access() or exists(select payload from public.edge_member_archive) then raise exception 'Canceled access permitted';end if;end $$;
select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-000000000072","role":"authenticated","is_anonymous":true}',true);
do $$ begin if public.edge_has_member_access() or exists(select payload from public.edge_member_archive) then raise exception 'Anonymous user has premium access';end if;end $$;
reset role;
do $$ begin
 if has_column_privilege('anon','public.edge_member_archive','payload','SELECT') or has_function_privilege('anon','public.edge_membership_status()','EXECUTE') or has_function_privilege('authenticated','edge_internal.edge_publish_member_archive()','EXECUTE') then raise exception 'Public grant too broad';end if;
 if not has_column_privilege('anon','public.edge_mvp_snapshot','payload','SELECT') then raise exception 'Free feed broken';end if;
end $$;
select 'EDGE Membership RLS and entitlement tests passed; rollback follows' as result;
rollback;