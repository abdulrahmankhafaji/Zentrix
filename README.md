# ZENTRIX CRM — Multi-Tenant Full-Stack SaaS Platform

> **Manage Relationships. Drive Growth.**
> Next.js 16 (App Router, React 19) + NestJS 10 + Prisma monorepo, built from the 38 ZENTRIX CRM
> UI/UX screens, with English ↔ Arabic (RTL) switching and light/dark themes.

**Status: runs locally on SQLite or PostgreSQL, hardened backend, not production-verified.**
Read [`docs/AUDIT_REPORT_FINAL.md`](docs/AUDIT_REPORT_FINAL.md) before deploying. The short
version: the API, database, authorization and tenant isolation are repaired and covered by 64
automated tests; production still needs a payment provider, an email provider, a PostgreSQL
staging run, and a Next.js major upgrade (see section F of that report).

## Architecture

- **`apps/web`** — Next.js 16 App Router, React 19, TypeScript, Tailwind (Emerald Intelligence palette),
  TanStack Query, Recharts, dnd-kit, next-themes, bilingual EN/AR with `dir` switching.
- **`apps/api`** — NestJS 10 REST API under `/api/v1`, Swagger at `/api/docs` (non-production),
  Helmet, CORS allowlist, HttpOnly session cookies, RBAC guards, tenant isolation, Socket.IO.
- **`apps/api/prisma`** — 39-model schema: SQLite for local development
  (`schema.prisma`), PostgreSQL 17 for production (`schema.postgresql.prisma`) with a committed
  baseline migration.

## Quick start (local, SQLite)

```bash
# 1. Backend
cd apps/api
npm ci
cp ../../.env.example .env        # DATABASE_URL="file:./dev.db"
npx prisma generate
npx prisma db push
npm run db:seed
npm run build
npm run start                     # http://localhost:4000/api/v1

# 2. Frontend (second terminal)
cd apps/web
npm ci
npm run build
npm run start                     # http://localhost:3000
```

- Frontend: http://localhost:3000
- API: http://localhost:4000/api/v1
- Swagger: http://localhost:4000/api/docs

## Demo accounts (development only)

Password for all seeded users: `ZentrixDemo!2026` (override with `SEED_DEMO_PASSWORD`).

| Email | Organization | Role |
| --- | --- | --- |
| `alex@zentrix.example.com` | Zentrix Demo Org | Owner |
| `sarah@zentrix.example.com` | Zentrix Demo Org | Sales Manager |
| `michael@zentrix.example.com` | Zentrix Demo Org | Sales Rep |
| `olivia@zentrix.example.com` | Zentrix Demo Org | Viewer |
| `layla@horizon.example.com` | Horizon Ventures (second tenant) | Owner |
| `superadmin@zentrix.example.com` | Platform | Super Admin (`/super-admin/dashboard`) |

## Tests

```bash
cd apps/api
npm run build

npm test                 # SQLite (default): 73 tests, disposable database
npm run test:postgres    # PostgreSQL: same 73 tests, creates and drops its own database
# TEST_DATABASE_URL="postgresql://user:pass@host:5432/postgres" npm run test:postgres
```

The runner creates a disposable database, applies the schema, seeds it, boots the compiled API and
exercises it over HTTP — unit helpers, auth, tenant isolation, RBAC/escalation, invitations, CRM
workflows, billing/webhooks, plan limits and the platform audit trail. Both dialects run the same
suite; dialect differences (case-insensitive search, Decimal money, PRAGMA) are handled in code and
guarded by tests. See [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md).

## Documentation

| Document | Contents |
| --- | --- |
| [`docs/AUDIT_REPORT_INITIAL.md`](docs/AUDIT_REPORT_INITIAL.md) | findings before repairs |
| [`docs/AUDIT_REPORT_FINAL.md`](docs/AUDIT_REPORT_FINAL.md) | findings after repairs + A–G handover |
| [`docs/SECURITY_REPORT.md`](docs/SECURITY_REPORT.md) | auth, authorization, tenant isolation, API, billing, AI |
| [`docs/BACKEND_ARCHITECTURE.md`](docs/BACKEND_ARCHITECTURE.md) | modules, request flow, tenant resolution |
| [`docs/DATABASE_DOCUMENTATION.md`](docs/DATABASE_DOCUMENTATION.md) | entities, constraints, indexes, migrations, backups |
| [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) | every endpoint with permissions and payloads |
| [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) | commands, results, what is not tested |
| [`docs/DEPLOYMENT_GUIDE.md`](docs/DEPLOYMENT_GUIDE.md) | local, PostgreSQL, Docker, proxy, Stripe, checklist |
| [`docs/CHANGELOG_REPAIRS.md`](docs/CHANGELOG_REPAIRS.md) | every meaningful change and its test |
| [`docs/REMAINING_WORK.md`](docs/REMAINING_WORK.md) | what is not built yet, in priority order |

## Security notes

- Session cookies are HttpOnly, SameSite=Lax and Secure in production.
- Tenant identity comes from the session, never from the request body or headers.
- Every cross-record reference (`ownerId`, `companyId`, `contactId`, `stageId`, `roleId`, …) is
  validated against the caller's organization before it is written.
- Rate limits: 240 requests/min globally, 10 logins/min, 5 registrations/min per IP.
- The Stripe webhook verifies its signature over the raw body and is idempotent.

## Deploying

Two Vercel projects (web + api) and one free Neon Postgres database. Full instructions, the complete
environment-variable list and an honest list of what behaves differently on serverless:
[`docs/DEPLOY_VERCEL.md`](docs/DEPLOY_VERCEL.md).

Quick start on Vercel:

1. Import the repo twice. Root Directory `apps/api` (build command `npm run vercel-build`) and Root
   Directory `apps/web` (Next.js default).
2. Create the Neon database from the Vercel Marketplace and copy both connection strings.
3. Run the migrations once against the direct (unpooled) string:
   `DATABASE_URL="<direct>" npx prisma migrate deploy --schema prisma/schema.postgresql.prisma`
4. Set the environment variables from the table in that doc, then redeploy both projects.
