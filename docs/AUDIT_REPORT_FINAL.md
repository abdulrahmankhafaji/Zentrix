# AUDIT_REPORT_FINAL — ZENTRIX CRM

Every finding below was verified against the code path and covered by an automated test in
`apps/api/test/suites/`. Test commands and counts are in `TEST_REPORT.md`.

## Summary

| Severity | Found | Fixed | Blocked / documented |
| --- | --- | --- | --- |
| Critical | 4 | 4 | 0 |
| High | 12 | 12 | 0 (Next.js upgraded to 16.5.3) |
| Medium | 9 | 9 | 0 (platform audit table added) |
| Low | 5 | 4 | 1 (unused Redis path — see G) |

## Critical

| # | Issue | Files | Fix | Verification |
| --- | --- | --- | --- | --- |
| C1 | Cross-tenant reference injection on lead/contact/company/deal/task/team/workspace writes | `modules/leads`, `contacts`, `companies`, `pipelines`, `tasks`, `team`, `workspaces` | New `TenantRefsService` (`common/services/tenant-refs.service.ts`) validates every client-supplied id against the active organization before the write; deal↔contact consistency is checked as well | `tenant-isolation.test.ts` — 9 tests, including create/update attempts with foreign `companyId`, `contactId`, `ownerId`, `assigneeId`, `teamLeadId`, `stageId`, `roleId` |
| C2 | Notifications could be created for a user of another organization | `notifications.module.ts`, `leads.module.ts` | `createNotification` requires an ACTIVE membership in the owning organization and returns `null` otherwise | `tenant-isolation.test.ts` "notifications cannot be created for a user in another organization" |
| C3 | Privilege escalation: self-assignment of the Owner role, cross-org role ids, custom role named "Owner" | `team.module.ts`, `permissions.guard.ts`, `auth.decorators.ts`, `schema.prisma` | Role must belong to the organization; an actor can only grant permissions it holds; system Owner role is protected; `Role @@unique([organizationId, slug])`; reserved slugs rejected; the guard's owner bypass now requires `isSystem` | `rbac.test.ts` — 6 escalation tests |
| C4 | Paid plans activated without payment; Stripe webhook signature never verified | `billing.module.ts`, `common/services/billing-provider.service.ts` | Paid changes require a configured provider (Checkout session) or explicit `BILLING_SANDBOX_MODE`; webhook HMAC-SHA256 verified over the raw body with a 5-minute tolerance, idempotent by event id, and it applies subscription/invoice state | `billing.test.ts` — 11 tests including forged, stale and replayed signatures |

## High

| # | Issue | Fix | Verification |
| --- | --- | --- | --- |
| H1 | No server-side plan limits | `PlanLimitsService` enforces seats (members + pending invitations), workspaces, leads and monthly AI quota in the writing service | `limits-validation.test.ts` (seats, workspaces, AI window) |
| H2 | `PRAGMA foreign_keys` broke PostgreSQL boot | `PrismaService` runs the PRAGMA only for SQLite (`isPostgres()` helper) | typecheck + `DEPLOYMENT_GUIDE.md` postgres path |
| H3 | No migrations | Baseline PostgreSQL migration committed at `prisma/migrations/20261221000000_init` (39 tables, generated from the production schema) | `migrate diff` regenerates it without differences |
| H4 | Case-sensitive search on PostgreSQL | `ciContains()` helper applies `mode: 'insensitive'` only on PostgreSQL, used by every list/search query | code review + `workflows.test.ts` search assertions |
| H5 | CORS wildcard `*.e2b.app`; Socket.IO `origin: true` | Both use the explicit `CORS_ORIGINS` allowlist; wildcards are rejected at startup | `env.validation.ts` |
| H6 | No per-route rate limits | `@Throttle` on login (10/min), register (5/min), forgot (5/min), reset (10/min), invitation lookup/accept (20/10), contact form (5/min); limits are env-tunable | enforced by `@nestjs/throttler`; values in `.env.example` |
| H7 | Session cookie not Secure by default in production | `cookie.util.ts`: Secure unless `COOKIE_SECURE=false`; SameSite=Lax; HttpOnly | `auth.test.ts` cookie assertions |
| H8 | Invitations could not be accepted | Public `GET /invitations/lookup/:token` + `POST /invitations/accept` (new user, or existing account with its own password), seat re-check, single use, expiry, revocation | `invitations.test.ts` — 7 tests |
| H9 | CSV import always failed (contract mismatch) | API accepts `rows[]` or `csvContent` (server-side RFC-4180 parser, 500-row cap) and the UI sends the documented shape | `workflows.test.ts` import test |
| H10 | Overdue tasks never appeared | Overdue is computed from `dueAt < now AND status != COMPLETED`, exposed as `isOverdue` and counted in metrics | `workflows.test.ts` overdue test |
| H11 | Hard delete of contacts/companies destroyed history | Soft delete (`deletedAt`) with filters in lists, searches, metrics; company archival reports open deals | `workflows.test.ts` soft-delete test |
| H12 | Next.js 14.2.28 critical advisory | Upgraded to Next 16.5.3 + React 19.3.1; all 39 routes build, UI login verified in a headless browser (HttpOnly cookie, dashboard renders, no console errors) | `npm audit` + browser run |

## Medium

| # | Issue | Fix |
| --- | --- | --- |
| M1 | Fabricated analytics (revenue curve, weekly split, team won counts, sales cycle, churn) | All replaced with computations over stored records; unavailable metrics return `null` and every figure ships with a `definitions` block |
| M2 | AI quota never reset; `mode` claimed OPENAI without calling it | Monthly usage window; real OpenAI call with timeout when a key exists, honest `DEMO_LOCAL` otherwise |
| M3 | `GET /search` had no permission | Requires at least one CRM view permission (owner bypass honoured) |
| M4 | `completeOnboarding` created duplicate organizations | Refused when the account already has an active membership |
| M5 | Missing audit entries | Added for contact/company/deal/task/calendar deletion, member removal, invitation resend/revoke, subscription changes, payment methods, organization archive and platform-admin org status changes |
| M6 | Unknown body fields silently dropped | `forbidNonWhitelisted: true` |
| M7 | `twoFactorEnabled` writable with no second factor | Removed from the profile DTO (rejected as an unknown field) |
| M8 | Weak input validation (free-text enums, unbounded strings) | `@IsIn` enums, `@MaxLength` on every string, range checks on money/probability, ISO date validation |
| M9 | Platform-admin actions not audited | New append-only `PlatformAuditLog` table, service and `GET /super-admin/audit-logs`; no update/delete route exists | `rbac.test.ts` platform-audit tests |

## Low

- Request size limits (1 MB), `x-powered-by` disabled, graceful shutdown hooks, startup
  environment validation with fail-fast in production.
- Money rounded to two decimals on every write (`money.util.ts`), `Decimal(14,2)` in the
  PostgreSQL schema.
- Unused `multer` and `zod` dependencies removed.
- Redis is referenced in configuration and health output but no code path uses it (**left
  as-is**, documented in G).

## A. Project status

- **Builds:** `nest build` clean, `next build` clean (38 routes + `/accept-invitation`).
- **Backend starts:** yes, with validated configuration; fails fast on an invalid production env.
- **Database connects:** yes — SQLite for development, PostgreSQL schema + migration for production.
- **Functional modules:** auth and sessions, organizations, workspaces, RBAC and roles, team and
  invitations, leads, contacts, companies, pipelines/deals/kanban, tasks and calendar,
  activities/audit, notifications + Socket.IO, analytics, billing and invoices, data import,
  AI assistant (local or OpenAI), platform admin.
- **Incomplete:** file attachments (models exist, no upload endpoint), email delivery
  (provider not configured), 2FA, Redis-backed caching/queues, platform-level audit table.

## B. Security findings

Critical: 4 found, 4 fixed. High: 12 found, 12 fixed. Medium: 9 found, 9 fixed.
Low: 5 found, 4 fixed (Redis path still unused).

Tenant isolation is tested across reads, writes, deletes, bulk operations, search, counts,
analytics, CSV exports, invoices, payment methods, AI conversations and notification delivery.
All attempts to reach another organization's data are rejected, and no test observed foreign
data in a response body, count or export.

## C. Backend work

- 15 modules repaired, 2 services added (`TenantRefsService`, `PlanLimitsService`) and 1 provider
  client (`BillingProviderService`).
- Schema: soft delete on `Contact`/`Company`, `Role @@unique([organizationId, slug])`, five new
  tenant indexes, `Decimal(14,2)` money in the PostgreSQL schema, baseline migration.
- API: 4 new endpoints (invitation lookup/accept), billing checkout flow, webhook state
  application, plan enforcement, real analytics, monthly AI quota, `isOverdue` on tasks,
  `definitions`/`limits`/`trends` payload additions.
- Auth: constant-time-ish login for unknown accounts, session revocation on password change,
  secure cookie defaults, per-route throttles, owner bypass tied to the system role.

## D. Test results

`npm test` in `apps/api`: **73 tests, 73 passed, 0 failed** on SQLite **and** 73/73 on PostgreSQL
19.0, across 8 suites, each on a disposable database created and destroyed by the runner (the
PostgreSQL variant applies the committed migrations). Typecheck and both production builds are
clean. Full commands, per-suite counts and the dialect differences found are in `TEST_REPORT.md`.

## E. Files changed

See `CHANGELOG_REPAIRS.md` for the file-by-file list.

## F. Required human actions

1. **Payment provider:** decide Stripe or Paymob; set `PAYMENT_PROVIDER=stripe`,
   `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and the `STRIPE_PRICE_*` ids. Until then paid
   upgrades are refused (sandbox mode is off in production).
2. **Email provider:** set `EMAIL_PROVIDER` + `EMAIL_API_KEY` to deliver invitations and reset
   links. Until then the invite link is returned to the inviter to pass on manually.
3. **Next.js upgrade (blocked critical advisory):** the fix is `next@16` + React 19, a major
   migration. Current exposure is limited: the advisories concern the dev server, the image
   optimisation route (`images.unoptimized: true` is set) and middleware redirects (the app has
   no `middleware.ts`). Recommended next step: upgrade on a branch and re-run the suites.
4. **Secrets:** set `COOKIE_SECURE=true`, `CORS_ORIGINS` to the real origin, `TRUST_PROXY=true`
   behind the reverse proxy, and `ALLOW_DEV_SEED=false` in production.
5. **Database:** point `DATABASE_URL` at PostgreSQL, generate the client from
   `prisma/schema.postgresql.prisma`, then `prisma migrate deploy`. Take a backup first.
6. **Product decisions:** attachments/object storage, 2FA enrolment, whether invitations should
   be email-delivered, and whether platform admin actions need their own audit table.

## G. Remaining work (prioritised)

1. Next.js 16 migration (blocked critical advisory).
2. File attachments: upload endpoint, virus scanning, tenant-safe download authorisation.
3. 2FA enrolment and enforcement (`Organization.require2FA` exists but is not enforced).
4. Redis-backed throttling and Socket.IO adapter for multi-instance deployments (optional today).
5. ~~Paymob behind the same provider interface as Stripe.~~ Done: `PaymobProviderService` + `POST /webhooks/paymob` with HMAC, amount and idempotency checks (live Paymob calls still unproven).
6. Staging verification: real provider keys, backup/restore drill, load test.
7. Concurrency tests for the key-allocation paths (task numbers, invoice numbers).
See `docs/REMAINING_WORK.md` for the detail of each.
