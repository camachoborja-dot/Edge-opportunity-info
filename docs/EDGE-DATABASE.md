# EDGE Database v0.3 — setup (pending dedicated project)

Do not apply the SQL to an unrelated Supabase project. Create a dedicated EDGE project in the organization explicitly selected by its owner. Review price before accepting any paid resource.

1. Apply `supabase/edge-database-v0.3.sql` once, using the SQL Editor or the migrations connector. This is a reviewed initial DDL script, not a generated CLI migration.
2. Verify all eight tables, RLS enabled, explicit grants and service-only RPC execution. Run `supabase/verify-edge-database.sql` on the dedicated database before its first ingestion (all synthetic rows are rolled back). Test one real ingestion and repeat the same snapshot to test idempotency. Test with two authenticated test users before enabling account features.
3. Add server-only variables to the EDGE Vercel project: `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`), and a randomly generated `EDGE_INGEST_SECRET` of at least 32 characters. Do not commit or share the values.
4. From an authenticated server/admin client, POST to /api/ingest with Authorization: Bearer <EDGE_INGEST_SECRET>. The API uses only the existing eight connectors; no new API keys are needed to run the three currently responding.
5. GET /api/feed. It should return storage=supabase, a fetchedAt value and real items; check statuses and stale flag. Until configuration, the app keeps its current live feed. On database failure, no simulated data is substituted.
6. Add a protected scheduler later (EDGE Automation), and test Auth with RLS before syncing preferences and favorites. No billing, user account UI, new APIs or background jobs are enabled here.

Data model: 14 categories, 8 source connectors, ingestion runs, opportunity records, observations, user preferences, radars, saved opportunities. Only authorized source images are stored. The database stores the latest sample and previous observations; a missing item is not declared sold out or expired. The source's date is distinct from the detection timestamp. No fabricated numeric prices are parsed out of labels.

Security: service-only shared tables/RPC, owner-only preferences, radars and saves with RLS. The current MVP server feed is not a paid members-only endpoint yet. Never expose service keys in frontend code. No third-party credentials or user records in this repository.
