# EDGE Account v0.6 — private account pilot

Implemented in the preview branch: /account.html, /api/account, /edge-account.js, and integration into Discover, My Radar and Watchlist. Email/password authentication uses Supabase Auth and the existing publishable key. Cookies are Secure, HttpOnly, SameSite=Lax, host-only. The API verifies the user via Supabase, then uses that user's access token and RLS; it never uses a service-role secret. POST requests require a same-origin Origin and JSON content. User data is never put into the shared snapshot or guest localStorage. Existing guest data is not silently imported into an account.

Database migration and rollback-only RLS verification executed successfully. SQL fixtures with two identities were rolled back. Verified the live auth settings endpoint: email enabled, email auto-confirmation disabled, provider signups not disabled; no Auth users or private account rows exist. API tests and UI tests were simulated, not a live login. No test mail was sent.

## Controlled activation checklist
1. Verify the current preview in a real browser and publish only after approval/testing. The administrative Vercel connection remains restricted. Branch previews use separate host cookies.
2. Set the intended stable HTTPS Site URL and exact /account.html confirmation redirect in Supabase Authentication > URL Configuration. The signup flow uses a PKCE challenge, does not redeem confirmation codes, and asks users to log in after confirming email.
3. Supabase default mail service only supports authorized team addresses and limited volume. Configure and test SMTP for public users before launch; no paid service has been authorized. Test signup, confirmation, sign-in, refresh, and sign-out from two actual accounts.
4. Complete and approve the privacy notice (/privacy.html is explicitly a draft), terms, data-subject rights/contact, and retention/deletion workflow. Add appropriate signup abuse protection.
5. The app signup endpoint is disabled by default; enable EDGE_SIGNUP_ENABLED=true in Vercel only when the above checks are complete. This application flag does NOT disable Supabase Auth's direct signup endpoint; the provider setting must be separately managed in Supabase Dashboard > Authentication > Providers/settings. The provider currently allows signup with email confirmation. Keep it disabled or restricted during a closed pilot if needed. Do not disable email confirmation.
6. Existing member login is available in the code. Account features remain free; no Stripe, payments or subscription entitlements are connected. Password recovery and member notification delivery are deferred until email setup.

RLS isolation: own preferences, radar rows, saved IDs; anonymous sessions cannot access them; saved inserts require the ID to appear in the current public snapshot. Out-of-feed saved IDs remain in account and can be removed. The UI shows records in the current feed and marks missing records separately; it does not invent historical listings. No private data is persisted in the public feed.

SQL: supabase/edge-account-v0.6.sql and supabase/verify-edge-account.sql.
