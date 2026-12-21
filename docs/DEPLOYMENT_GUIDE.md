# DEPLOYMENT_GUIDE — ZENTRIX CRM

## 1. Prerequisites

- Node.js 20+ and npm 10+
- PostgreSQL 17 (production) or nothing extra for local SQLite development
- Optional: Docker + Docker Compose, a reverse proxy (nginx/Caddy), a Stripe account, an email provider

## 2. Local setup (SQLite)

```bash
# backend
cd apps/api
npm ci
cp ../../.env.example .env          # DATABASE_URL="file:./dev.db"
npx prisma generate
npx prisma db push
npm run db:seed                      # demo organizations and users
npm run build
npm run start                        # http://localhost:4000/api/v1

# frontend (second terminal)
cd apps/web
npm ci
npm run build
npm run start                        # http://localhost:3000
```

Demo accounts are listed in `README.md` (password `ZentrixDemo!2026` unless `SEED_DEMO_PASSWORD` is set).

## 3. Environment variables

See `.env.example`. Required in production:

| Variable | Why |
| --- | --- |
| `NODE_ENV=production` | enables production guards and disables Swagger |
| `DATABASE_URL` | PostgreSQL connection string |
| `CORS_ORIGINS` | exact browser origins; wildcards are rejected at boot |
| `COOKIE_SECURE=true` | the API refuses to boot in production without it |
| `TRUST_PROXY=true` | only behind a proxy you control (client IPs for rate limiting) |
| `APP_URL` | invitation and checkout redirect links |
| `ALLOW_DEV_SEED=false` | demo seeding is refused in production |

Optional but recommended: `PAYMENT_PROVIDER` + `STRIPE_*`, `EMAIL_PROVIDER` + `EMAIL_API_KEY`
(or `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`), `OPENAI_API_KEY`, `STORAGE_PROVIDER`.

Email: `EMAIL_PROVIDER=console` (default) sends nothing and never logs a token; invitation links are
returned to the inviter instead. `resend` needs `EMAIL_API_KEY`; `smtp` needs `SMTP_HOST` and
usually `SMTP_USER`/`SMTP_PASS`.

## 3b. Running the test suite against both databases

```bash
cd apps/api && npm run build
npm test                  # SQLite, disposable temp database
TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5432/postgres" npm run test:postgres
```

The PostgreSQL run connects to the maintenance database in the URL, creates
`zentrix_test_<timestamp>`, applies the committed migrations, seeds, runs all 73 tests, then drops
the database. Point it at a development server, never at production: the database it creates is
safe, but it does create one.

## 4. Database

```bash
cd apps/api
npx prisma generate --schema prisma/schema.postgresql.prisma
npx prisma migrate deploy --schema prisma/schema.postgresql.prisma
npm run db:seed        # optional; demo data only
```

Back up first: `pg_dump -Fc "$DATABASE_URL" > backup-$(date +%F).dump`.
Rollback plan: restore the dump; never edit a committed migration.

## 5. Build and run

```bash
cd apps/api && npm ci && npm run build && node dist/src/main.js
cd apps/web && npm ci && npm run build && npm run start
```

The web app proxies `/api/v1`, `/api/docs` and `/socket.io` to `API_INTERNAL_URL`
(`next.config.mjs`), so the browser only talks to one origin.

## 6. Reverse proxy

```nginx
server {
  listen 443 ssl;
  server_name crm.example.com;

  location /socket.io/ { proxy_pass http://127.0.0.1:4000; proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; }

  location /api/ { proxy_pass http://127.0.0.1:4000;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme; }

  location / { proxy_pass http://127.0.0.1:3000;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }
}
```

## 7. Stripe

1. Create the product/prices, then set `STRIPE_PRICE_<PLAN>_<MONTHLY|ANNUAL>` for each plan.
2. Set `PAYMENT_PROVIDER=stripe`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.
3. Point the webhook endpoint at `https://<host>/api/v1/webhooks/stripe` for
   `checkout.session.completed`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`.
4. Verify the API logs no signature failures on a test purchase.

Without a provider, paid plan changes are refused; with `BILLING_SANDBOX_MODE=true` (demo only)
they apply locally with an explicit notice.

## 8. Docker

```bash
docker compose up -d --build
```

Before exposing publicly: remove the published `5432`/`6379` ports, set `POSTGRES_PASSWORD`,
`COOKIE_SECURE=true`, `CORS_ORIGINS`, and terminate TLS at the proxy.

## 9. Health, monitoring, backups

- `GET /api/v1/health/live` — process up. `GET /api/v1/health/ready` — database reachable.
- `GET /api/v1/health` — includes a database check.
- Logs: single-line errors with a request id; no secrets or tokens.
- Backups: nightly `pg_dump -Fc`, restore rehearsed quarterly.
- Metrics/error tracking are not wired (see `AUDIT_REPORT_FINAL.md` section G).

## 10. Post-deploy checklist

1. `/health/ready` returns `{"status":"ready"}`.
2. Login with a real account; the cookie is `Secure; HttpOnly; SameSite=Lax`.
3. Create a lead, convert it, move the deal, complete a task.
4. Invite a colleague and accept the link in a private window.
5. Open billing: the plan state matches the provider dashboard.
6. Trigger a test webhook: the subscription state changes once, and a replay changes nothing.
7. Run `npm test` in `apps/api` against a disposable database.

## Malware scanning (required before accepting untrusted uploads)

The API scans uploads only when `MALWARE_SCANNER=clamd` and a clamd daemon is reachable at
`CLAMAV_HOST:CLAMAV_PORT` (default `127.0.0.1:3310`). Run `clamav/clamav` in the same network and
point the two variables at it, keeping its signature database updated (`freshclam`).

- A flagged file is quarantined (moved under a `quarantine/` prefix), never attached, and cannot be
  downloaded.
- A scanner that cannot be reached fails the upload with 503 rather than accepting the bytes.
- With no scanner configured, uploads are stored as `UNSCANNED`; `/health` shows
  `malwareScanner.configured: false`. Do not accept files from untrusted users in that state.

## CI

`.github/workflows/ci.yml` runs the API suite on SQLite and on PostgreSQL (service container),
both builds, the API typecheck and `npm audit --omit=dev --audit-level=high` on every push and pull
request. Keep it green: it is the only place both database dialects are exercised together.

## Runtime versions

NestJS 12 (express 5), Node 20 or newer, PostgreSQL 16 or newer, Next.js 16.5.
