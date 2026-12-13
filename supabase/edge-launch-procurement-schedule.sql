-- Daily at 06:35 Mexico City, UTC schedule
select cron.schedule('edge-procurement-daily','35 12 * * *',$job$select edge_internal.edge_refresh_procurement();$job$);
