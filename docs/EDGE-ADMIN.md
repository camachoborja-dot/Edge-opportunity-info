# EDGE Admin v0.8 — restricted preview

Implemented: /admin.html, an authenticated API extension in /api/account.js, and SQL in supabase/edge-admin-v0.8.sql. No new paid service, payment, admin identity, public signup activation or real trial was created.

## Control center
- Intelligence: real counts of stored/published records, archive, observations, ingestions, categories, scheduled jobs and successful scheduled runs.
- Sources: status of eight registered connectors; pause/resume ONLY the three existing named cron jobs. Pausing preserves the historical sample and stops collection.
- Opportunities: review up to 200 latest records and hide/restore with a reason. Moderation is applied to public and premium projections without deleting history; restored records must still meet feed rules. Previously downloaded client caches may persist.
- Users and Membership: up to 100 recent accounts, email verification, interest and current entitlement. Grant/revoke complimentary pilot access for verified users, 1–30 days, never a paid subscription. Active paid-style rows are not overwritten.
- Business: actual registrations, confirmed users, interested users, premium access including pilots. MRR, paid conversion and churn are null until actual billing data is available.
- Audit: last 30 operations. All mutations require explicit confirmation and a reason. Audit and admin allowlist are not writable by clients.

## Security and initial owner
No admin has been assigned. First create a verified owner account using the approved Supabase Auth setup, or create it securely in the Supabase dashboard after owner identity verification. Do NOT paste passwords or tokens into chat. Only a trusted database administrator may insert the verified user's exact UUID into edge_admin_private.admins. Never assign admin based only on a user-supplied email, user_metadata or browser storage. No self-promotion API exists. Revocation: authorized DB administrator sets active=false. The private definer dispatch checks a live auth.sessions row, confirmed non-anonymous user, active allowlist and AAL2 for every dashboard/read/write operation. AAL1 can only check admin access and set up/verify TOTP. All admin calls use the user's token; service-role secrets are not needed in Vercel. The MFA setup UI returns a secret once to its owner for manual entry in an authenticator; it is not persisted by the application. Real TOTP flow and browser need testing before deployment.

## Verification
supabase/verify-edge-admin.sql uses rollback-only test users/sessions and proves non-admin rejection (including user_metadata spoof), AAL1 rejection, invalid-session rejection, moderation of both projections, source pause/resume, complimentary trial grant/revoke, audit and no anonymous access. SQL and simulated API/UI tests passed. Production still unchanged pending actual browser test, owner enrollment and release; account signup, custom SMTP, privacy approval and payment launch remain separate gates.

Latest verified DB counts at implementation: 40 stored/public/archive records, 43 observations, 5 ingestions, 3 active jobs, 0 confirmed scheduled successes, 0 real users, admins, memberships, moderation and audit entries. Counts are a snapshot, not hard-coded UI data.
