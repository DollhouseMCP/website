# Pricing waitlist intake

The static site submits to a first-party Worker on
`/api/pricing/waitlist`. The form needs no account, email app, or browser
storage. D1 stores only the selected product, email and submission time;
case-insensitive duplicates for the same product are accepted without a new
row or disclosure. No email is sent automatically. The scheduled job clears
entries older than 365 days; operators should remove a product's rows after its
launch updates are complete and honor deletion requests via the privacy inbox.
Do not put emails in analytics, chat, test fixtures, or app logs.

## Before releasing the website change

1. Make sure Cloudflare proxies `dollhousemcp.com`. Provision an owned
   D1 database, replace the placeholder ID, and apply the migration.
2. Validate on a staging hostname with its own origin, database, route and
   rate limit namespace. Use synthetic email only. Verify mobile and desktop
   submissions, one stored row, a repeat that adds no row, and retries on errors.
3. With production approval, attach only the exact
   `dollhousemcp.com/api/pricing/waitlist` route, set `INTAKE_ENABLED` to
   `true`, and verify that it saves a synthetic request before releasing
   the static page. Remove the synthetic record. Disable intake or roll
   back the website change if production validation fails.
4. Assign an owner for the private list and deletions. Confirm the cron,
   abuse monitoring and a limited Cloudflare edge/WAF budget. The Worker
   limit is per IP and location, not a hard global cap.

Run unit and SQL integration tests from the repo root:
`node --test tests/pricing-waitlist.test.mjs`.
