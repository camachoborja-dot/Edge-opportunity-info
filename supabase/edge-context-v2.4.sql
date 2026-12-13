-- EDGE Context 2.4. Optional user-chosen settings only, no GPS, tracking or inferred financial capacity.
create table public.edge_context_preferences(
 user_id uuid primary key references auth.users(id) on delete cascade,
 city text not null default 'any' check(city in ('any','cdmx','puebla','guadalajara','monterrey','merida','queretaro','tijuana','madrid','barcelona','san-francisco')),
 mode text not null default 'auto' check(mode in ('auto','today','weekend','learn','opportunities','surprise')),
 budget text not null default 'any' check(budget in ('any','free','500','1500','5000')),
 use_time boolean not null default true,
 updated_at timestamptz not null default now()
);
alter table public.edge_context_preferences enable row level security;
revoke all on public.edge_context_preferences from public,anon,authenticated;
grant select,insert,update,delete on public.edge_context_preferences to authenticated,service_role;
create policy edge_context_read on public.edge_context_preferences for select to authenticated using((select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
create policy edge_context_insert on public.edge_context_preferences for insert to authenticated with check((select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
create policy edge_context_update on public.edge_context_preferences for update to authenticated using((select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false') with check((select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
create policy edge_context_delete on public.edge_context_preferences for delete to authenticated using((select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false');

-- Optional context features of editorial objects, based on source facts, not attributes of users.
-- Dates in these features describe announced events, not artificial scarcity.
-- The published prices below are only entry/course fees, not total costs or guaranteed availability.
update public.edge_editorial_briefs b set brief=jsonb_set(b.brief,'{contextFeatures}',v.features,true)
from (values
 ('indep-smm06-smi02-2026-12','{"cities":["cdmx"],"startsOn":"2026-12-16","endsOn":"2026-12-18"}'::jsonb),
 ('life-unam-agentes-ia-2027-01','{"startsOn":"2027-01-11","endsOn":"2027-01-22","cost":{"amount":1300,"currency":"MXN","basis":"course","status":"published"}}'::jsonb),
 ('life-volaris-puebla-conexiones-dic-2026','{"cities":["puebla"]}'::jsonb),
 ('life-lospinos-posadas-bosque-2026','{"cities":["cdmx"],"startsOn":"2026-12-18","endsOn":"2026-12-20","cost":{"amount":0,"currency":"MXN","basis":"entry","status":"published"}}'::jsonb),
 ('life-cdmx-luces-invierno-2026','{"cities":["cdmx"],"startsOn":"2027-01-01","endsOn":"2027-01-01","cost":{"amount":0,"currency":"MXN","basis":"entry","status":"published"}}'::jsonb)
) v(id,features) where b.opportunity_id=v.id and b.status='approved';
