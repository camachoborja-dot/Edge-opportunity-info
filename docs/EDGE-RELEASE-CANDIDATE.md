# EDGE release candidate — 0.9 plus Auction Intelligence

This is a billing-disabled pilot. The public production branch has not been advanced. No new paid services or user accounts were created.

## Verified in this launch pass
- Supabase project edge-intelligence is healthy; GlobalPulse is on the Free plan.
- Existing feed: 52 real records, 55 observations. Keep these separate from auction reference rows.
- INDEP open data, September 2026 resource 66d88079-60bb-42cb-9612-40812a128eb6: all 1,760 rows imported with complete pagination and unique source IDs; 1,152 sold rows have positive starting and selling prices. Raw reference data stays private, a public aggregate omits buyer/location of buyer, raw descriptions and identifiers. Source: https://www.datos.gob.mx/dataset/resultado_eventos_comerciales_indep ; license CC BY 4.0. The reference is historical, not current inventory. No estimates of market value or savings.
- GET /api/auction-reference and /auction-intelligence.html are implemented. The aggregate's direct Supabase HTTP response was verified at 200.
- Four production source schedules remain unchanged. A one-time pg_cron probe ran successfully and removed itself. This confirms the scheduler, not the next run of each source.
- Chromium local-browser smoke test (GitHub Actions run 49138649880, commit ea2c2e21be37d1d5dbc75c01d1243fdf6e95ee81) passed. Uses actual repository pages with local synthetic API fixtures, no production secrets or traffic. Vercel CI check on the same commit succeeded.
- Current INDEP sale inventory in the open-data catalog has a September 2026 cutoff. Do not treat those properties as available in December. The December event is one verified official notice, not individual auction lots.

## Remaining release gates
1. Owner: in the actual Supabase project Authentication > Users create/invite the verified owner, privately set credentials, verify email ownership. No owner account existed at last check. Trusted DB administrator assigns the exact verified UUID to edge_admin_private.admins. Do not automatically promote based on email or editable metadata. Set up and verify TOTP from /admin.html. Test owner login, MFA, revoke, guest rejection, admin audit and account recovery with real accounts.
2. Vercel: the connected team reports no matching project for repo ID 1494602478, while GitHub receives preview build successes. Use the actual project's Dashboard > Deployments to open the exact preview and verify /api/feed, /api/auction-reference, /account.html, /membership.html, /admin.html in a real browser against the live API. Reauthorize project-level access if necessary. Do not disable deployment protection or paste tokens/passwords into chat. Production release only after these checks; keep the previous production deployment available for rollback.
3. Before public signup: review provider-level signup settings in Supabase, stable URL/redirect configuration, custom SMTP, approved privacy notice, abuse protection, deletion/recovery flow. EDGE_SIGNUP_ENABLED remains off in app by default. Do not set email autoconfirm or enable billing to bypass testing.
4. Future source ingestion: require official or authorized data, license/terms, source date, current status, original link and stable identifier. Do not turn stale reference snapshots into offers. No new paid service without explicit authorization.
5. Real payment integration remains a separate approved phase.

## Reproduction
`node tests/launch-browser-smoke.mjs` (Node 22+, Chrome/Chromium). GitHub Actions uses a standard public-repository runner, no private tokens. SQL migration: supabase/edge-auction-intelligence-v1.sql. The import function is private; only trusted DB roles can execute it. Reimport this fixed resource only when deliberately checking revisions; do not schedule redundant historical queries.


## EDGE 2.0 — Full Screen Experience
- Discover fills the available viewport (100dvh minus the safe-area-aware four-tab navigation), with an edge-to-edge source/illustrative image, contrast scrim and overlay content.
- Discover uses only real records in the existing public feed. Image provenance, source, deadline, stale-state warning and the meaning of EDGE Score remain explicit.
- Touch right/left and accessible buttons/keyboard record interest/pass. Upward gesture or tap opens a full-screen scrollable analysis without changing a preference. Undo is preserved. Animation respects reduced motion.
- Me interesa groups the user's decisions by market, with review, filter and reset. Navigation: Discover / Me interesa / Radar / Cuenta. Existing mosaic, source directory, saved records, membership and auction-reference tools remain reachable.
- No new dependencies, data providers, database changes, user tracking or payments. Guest decisions remain local; authenticated decisions use the existing private account API.
- Browser smoke test covers layout geometry at 393x852, 320x568 and 852x393, full-screen analysis, gestures, collection and previous account/data guards. Test fixtures are local and not production inventory.
- Deployment remains a preview until live account and production deployment checks pass.
