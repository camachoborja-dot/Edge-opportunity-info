-- Schedules UTC. Banco Mundial 06:05 CDMX; HN every 2h; Lever every 3h.
-- Only these named jobs belong to EDGE. No paid services or new API keys.
create extension if not exists pg_cron;
select cron.schedule('edge-worldbank-daily','5 12 * * *',$job$select edge_internal.edge_refresh_source('worldbank');$job$);
select cron.schedule('edge-hackernews-2h','10 */2 * * *',$job$select edge_internal.edge_refresh_source('hackernews');$job$);
select cron.schedule('edge-lever-3h','20 */3 * * *',$job$select edge_internal.edge_refresh_source('lever');$job$);
-- GDELT is deliberately not scheduled until its upstream response is reliable.
