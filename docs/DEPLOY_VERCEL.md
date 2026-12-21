# Deploying ZENTRIX on Vercel with a free Neon database

Two Vercel projects (web + api) and one Neon Postgres database. Everything below is on free tiers and
needs no card. **This has not been deployed** — the parts that were verified locally are listed at the
end.

## Why two projects

- `apps/web` is Next.js. It deploys to Vercel unchanged.
- `apps/api` is a long-running NestJS server with a Socket.IO gateway and disk uploads. Vercel runs
  functions, not servers, so the API is adapted rather than dropped in: see "Serverless adaptation".

## 1. Database: Neon

1. In Vercel: **Marketplace → Neon → Create** (sign in with GitHub). The integration creates the
   project and injects the connection variables into whichever Vercel project you link it to.
2. From Neon's dashboard copy two strings:
   - **Pooled** connection string (host contains `-pooler`). This becomes `DATABASE_URL`.
   - **Direct** connection string (no `-pooler`). Migrations use this one.
3. Bring the schema up once, from your machine, in `apps/api`:

```bash
DATABASE_URL="<direct-connection-string>" npx prisma migrate deploy --schema prisma/schema.postgresql.prisma
```

Optional demo data (creates the sample organizations and the demo accounts):

```bash
DATABASE_URL="<direct-connection-string>" ALLOW_DEV_SEED=true SEED_DEMO_PASSWORD='<a password you choose>' npx ts-node prisma/seed.ts
```

Do not seed a database that will hold real customer data.

## 2. API project on Vercel

- **Add New Project → import the repo → Root Directory `apps/api`**, framework preset "Other".
- Build command: `npm run vercel-build` (runs `prisma generate` against the PostgreSQL schema, then
  `nest build`). Output is not used; `api/index.js` is the function.
- Node version 22.

Environment variables (see the full table below). The ones only you can obtain: everything from Neon
(`DATABASE_URL`), and any email/payment keys you choose to use.

## 3. Web project on Vercel

- **Add New Project → same repo → Root Directory `apps/web`**, framework preset Next.js.
- Environment variables: `API_INTERNAL_URL=https://<your-api-project>.vercel.app`.
- Leave `NEXT_PUBLIC_API_URL` unset. The browser then calls `/api/v1/...` on the web app's own origin,
  and Next.js proxies it to the API (the rewrite in `next.config.mjs`). This is deliberate: the session
  cookie is `SameSite=Lax`, so a cross-site API call from `web.vercel.app` to `api.vercel.app` would
  not send the cookie and nobody could stay signed in.

## Environment variables

API project:

| Variable | Example | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://user:pass@ep-xxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&pgbouncer=true&connection_limit=1` | **From Neon** (pooled). The `pgbouncer`/`connection_limit` parameters matter on serverless. |
| `CORS_ORIGINS` | `https://zentrix-web.vercel.app` | The web origin, no trailing slash |
| `APP_URL` | `https://zentrix-web.vercel.app` | Used in invitation and reset links |
| `COOKIE_SECURE` | `true` | Cookies only over HTTPS |
| `NODE_ENV` | `production` | Vercel sets this; keep it |
| `ALLOW_DEV_SEED` | `false` | Must not be true on a real deployment |
| `MAX_UPLOAD_BYTES` | `4000000` | Vercel caps a request body at 4.5 MB |
| `EMAIL_PROVIDER` | `console` | `console` logs links instead of sending; use `smtp` or `resend` with keys |
| `MALWARE_SCANNER` | `none` | `clamd` needs a reachable clamd, which Vercel cannot host |
| `BILLING_SANDBOX_MODE` | `false` | `true` would allow plan changes without payment |
| `STORAGE_PROVIDER` | `s3` | Without it uploads are ephemeral (see below) |
| `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` | — | Only if `s3` |

Web project:

| Variable | Example | Notes |
| --- | --- | --- |
| `API_INTERNAL_URL` | `https://zentrix-api.vercel.app` | Server-side proxy target; no `/api/v1` suffix |

Optional, only if you use them: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_*`,
`PAYMOB_*`, `REDIS_URL`, `SMTP_*`, `EMAIL_API_KEY`, `OPENAI_API_KEY`.

## Serverless adaptation (what changed in the code)

- `apps/api/src/app.setup.ts` — the whole application configuration (global prefix, body parsers, raw
  body for webhook signatures, cookie parser, CORS, validation, Swagger) moved out of `main.ts` into
  `createApp()`, so the server and the function cannot drift apart.
- `apps/api/src/serverless.ts` — builds the app once per warm container, calls `app.init()` (no
  `listen`), and returns the Express instance as the handler. Vercel rewrites every path to
  `/api/index?path=<original>`; the handler restores the original URL so Nest routes as usual.
- `apps/api/api/index.js` — the function entry Vercel builds, requiring the compiled handler.
- `apps/api/vercel.json` — one build (`@vercel/node`) and the catch-all rewrite.
- `apps/api/prisma/schema.postgresql.prisma` — `binaryTargets = ["native", "rhel-openssl-3.0.x"]` so the
  query engine matches the Lambda runtime.
- `NotificationsModule` — the Socket.IO gateway is not registered when `VERCEL` is set (or
  `SERVERLESS=true`); notification writes still succeed and the client sees them on its next poll.

## What does not work the same way once deployed

| Thing | On Vercel | What to do |
| --- | --- | --- |
| Realtime notifications (Socket.IO) | No persistent connection, so the gateway is off | Clients poll; a hosted socket service is the upgrade path |
| File attachments | The filesystem is per-invocation. With `STORAGE_PROVIDER=local`, a file uploaded in one request may not be downloadable in the next | Set `STORAGE_PROVIDER=s3` (any S3-compatible bucket) for real use |
| Upload size | Vercel rejects request bodies over 4.5 MB | `MAX_UPLOAD_BYTES=4000000`, or upload straight to S3 |
| Malware scanning | No clamd to reach | `MALWARE_SCANNER=none`; files are marked `UNSCANNED` in the API and the UI |
| In-memory rate limiting | Each function instance counts separately | Acceptable for a demo; Redis (`REDIS_URL`) makes it shared |
| Long-running jobs | None exist in this app | — |

## Verified locally before writing this

- `nest build` produces `dist/src/serverless.js`; a local emulator that rewrites every request the way
  Vercel does (`/api/index?path=...`) served `/api/v1/health`, `/api/v1/auth/login` (cookie issued),
  `/api/v1/auth/me`, `/api/v1/leads`, a lead create and `/api/v1/analytics/dashboard` — all against a
  real PostgreSQL database with the committed migrations applied.
- `prisma migrate deploy` on an empty PostgreSQL database applied all migrations.
- `next build` with `API_INTERNAL_URL` set to the API, and the proxy worked: `/api/v1/health` and
  `/api/v1/auth/login` through the web origin returned 200/201.

Not verified: the actual Vercel build and runtime, Neon specifically (a local PostgreSQL 16 was used),
and the 4.5 MB body limit. Those need the deployment.
