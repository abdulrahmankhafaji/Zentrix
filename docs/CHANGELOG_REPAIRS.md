# CHANGELOG_REPAIRS — ZENTRIX CRM

Ordered by area. Every item links to the test that proves it.

## New files

| File | Purpose |
| --- | --- |
| `apps/api/src/common/services/tenant-refs.service.ts` | validates every client-supplied cross-record id against the active organization |
| `apps/api/src/common/services/plan-limits.service.ts` | plan entitlements (seats, workspaces, leads, monthly AI quota) |
| `apps/api/src/common/services/billing-provider.service.ts` | Stripe Checkout Session creation + webhook signature verification |
| `apps/api/src/common/utils/money.util.ts` | `toNum` / `round2` / `sumMoney` so Float (SQLite) and Decimal (PostgreSQL) behave identically |
| `apps/api/src/common/utils/prisma.util.ts` | `isPostgres`, `ciContains`, `normalizeEmail` |
| `apps/api/src/common/utils/cookie.util.ts` | session cookie options in one place |
| `apps/api/src/common/utils/throttle.util.ts` | env-tunable rate limits |
| `apps/api/src/config/env.validation.ts` | fail-fast configuration validation |
| `apps/api/test/lib.ts`, `test/run.ts`, `test/suites/*` | 64-test end-to-end suite with a disposable database |
| `apps/api/prisma/migrations/20261221000000_init/` | PostgreSQL baseline migration (39 tables) |
| `apps/web/src/app/accept-invitation/page.tsx` | invitation acceptance screen (was missing) |
| `docs/*` | audit, security, architecture, database, API, test, deployment, changelog |

## Behaviour changes

- **Tenant references validated** in leads, contacts, companies, deals, tasks, teams and
  workspaces (`tenant-isolation.test.ts`).
- **Notifications** require an ACTIVE membership of the owning organization.
- **Roles**: unique slug per organization, reserved slugs refused, role ids must belong to the
  organization, actors can only grant permissions they hold, system Owner role protected,
  last-Owner protection kept (`rbac.test.ts`).
- **Billing**: paid plans need a provider (Checkout) or explicit sandbox mode; Stripe webhook
  signature verified over the raw body with replay protection and state application; custom
  plans not self-activatable; downgrade below seat usage refused (`billing.test.ts`).
- **Plan limits** enforced for invitations, invitation acceptance, workspaces, leads, imports and
  AI requests (`limits-validation.test.ts`).
- **Invitations** can be accepted: public lookup + accept, single use, expiry, revocation,
  existing accounts must present their password (`invitations.test.ts`).
- **Leads**: duplicate active email per organization returns 409; conversion keeps money at two
  decimals; conversion blocked twice (`workflows.test.ts`).
- **Contacts/companies**: soft delete, relations preserved, archival reports open deals.
- **Tasks**: `isOverdue` computed at read time, `status=OVERDUE` filter, correct metrics.
- **Calendar**: rejects invalid dates and `endAt <= startAt`.
- **Analytics**: all fabricated series removed; real monthly won revenue, real weekly buckets,
  real team revenue from team membership, real average sales cycle, real churn with a stated
  formula; unavailable metrics return `null`; `definitions` published with the payload.
- **AI**: monthly quota window, real OpenAI call when configured, honest `DEMO_LOCAL` otherwise.
- **Auth**: comparable timing for unknown accounts, other sessions revoked on password change,
  secure cookie default, per-route throttles, onboarding cannot duplicate an organization.
- **Search** requires a CRM view permission; case-insensitive on both databases.
- **Validation**: unknown fields rejected, enums allowlisted, lengths and ranges bounded.
- **Audit**: added for deletions, member removal, invitations, subscription/payment changes,
  organization archive and platform-admin status changes.
- **Prisma**: SQLite PRAGMA only on SQLite; PostgreSQL can boot.
- **CORS/Socket.IO**: explicit allowlist, no wildcard subdomains, suspended organizations refused.

## Follow-up round

| Change | Why | Test |
| --- | --- | --- |
| Test runner takes its database from `TEST_DATABASE_URL` / `--database=`, creates and drops a disposable PostgreSQL database, applies committed migrations | the suite had only ever run on SQLite | 73 tests on each dialect |
| `DecimalSerializerInterceptor` | PostgreSQL `Decimal` serialises as a JSON string; the API contract must not differ by database | money assertions in workflows/billing |
| Shared `WEBHOOK_SECRET` constant in the test harness | a local `.env` could make the API and the tests sign with different secrets | billing suite |
| Cross-dialect case-insensitive search test | guards `ciContains()` on PostgreSQL | workflows suite |
| Next.js 16.5.3 + React 19.3.1; dropped `eslint.ignoreDuringBuilds` | closes the critical Next 14 advisory; Next 16 removed the built-in ESLint integration | `next build` + headless browser login |
| `PlatformAuditLog` table, service, `GET /super-admin/audit-logs`, migration `20261221120000_platform_audit` | platform-admin actions had no audit trail | `rbac.test.ts` platform audit |
| `EmailService` with console / SMTP / Resend behind `EMAIL_PROVIDER`; invitations and password resets use it | invitations could never be delivered | unit tests for the builders; invitation tests on the console path |

## Frontend

- Data Management now sends the API's documented payload (`entityType`, `fileName`, `csvContent`).
- Dashboard KPI trend labels come from the API or say "no previous-period data" (previously
  hardcoded `+12.8%`, `+8.4%`, `+18.2%`, `+4.6%`).
- Billing plans: handles the Checkout redirect, explains sandbox vs disabled state, disables
  upgrades when no provider is configured.
- Invitations: surfaces the single-use invite link (no email provider), adds resend, shows the
  delivery limitation explicitly.
- New `/accept-invitation` page.

## Removed

- `multer` and `zod` dependencies (unused).
- `twoFactorEnabled` from the profile DTO (no second factor exists).
- Wildcard `*.e2b.app` CORS rule.
- Hardcoded analytics series and the fake `nextPayment: 49`.

## Round 3 — attachments, 2FA, Redis, Paymob

| # | Change | Files | Why |
| --- | --- | --- | --- |
| 1 | Attachment upload/download/delete with tenant-scoped access | `apps/api/src/modules/files/files.module.ts`, `common/storage/storage.service.ts`, `main.ts` | Files existed as models only; a guessed file id must not resolve across tenants |
| 2 | `files.view` / `files.upload` / `files.delete` permissions added to the catalogue and role matrix | `common/permissions.constants.ts` | Uploading is a real permission, not something every member gets silently |
| 3 | Deal deletion removes its attachments and their stored objects | `modules/pipelines/pipelines.module.ts` | Otherwise deleting a deal leaks files forever |
| 4 | TOTP two-factor: enrolment, enforcement at login, hashed single-use recovery codes | `common/utils/totp.util.ts`, `modules/auth/auth.module.ts`, migration `20261221130000_two_factor` | `User.twoFactorEnabled` existed but nothing enforced it; a password alone still produced a session |
| 5 | Optional Redis for rate-limit counters, with in-process fallback | `common/services/redis.service.ts`, `common/services/throttler-redis.storage.ts`, `app.module.ts` | Multi-instance deployments need shared counters; a Redis outage must not break the API |
| 6 | Paymob provider: payment link, HMAC-verified callback, amount/currency checks, idempotency | `common/services/paymob.service.ts`, `modules/billing/billing.module.ts`, `config/env.validation.ts` | Egyptian customers pay through Paymob; it was rejected at boot |
| 7 | `/health` reports the real Redis state | `modules/misc/misc.module.ts` | The old output only echoed whether the variable was set |
| 8 | Test suites for attachments (11), 2FA (12), Paymob (5), TOTP and rate-limit storage (4) | `apps/api/test/suites/*` | Each behaviour above is asserted, not described |

Suite total moved from 73 to 105 tests, green on SQLite and PostgreSQL.

## Round 4 — Nest 12, malware scanning, organization 2FA, CI

| # | Change | Files | Why |
| --- | --- | --- | --- |
| 1 | NestJS 10 → 12 (express 5, swagger 12, throttler 6.8, CLI 12) | `apps/api/package.json`, `package-lock.json` | Clears the express 4 / body-parser / qs / swagger advisories: `npm audit --omit=dev` is now clean |
| 2 | Malware scanning: clamd INSTREAM client, quarantine, download refusal | `common/services/scanner.service.ts`, `modules/files/files.module.ts`, migration `20261221140000_malware_scan` | Uploads were stored and served unscanned |
| 3 | `scanStatus` / `scanSignature` / `scannedAt` on `FileAsset` | both Prisma schemas | The verdict has to be recorded, not assumed |
| 4 | Organization-level 2FA: enrolment-only sessions | `common/guards/auth.guard.ts`, `modules/auth/auth.module.ts`, migration `20261221150000_session_enrolment_gate` | `Organization.require2FA` was stored and ignored; blocking login outright would have locked members out of the only page that can fix it |
| 5 | GitHub Actions workflow: both suites on both databases, both builds, typecheck, audit | `.github/workflows/ci.yml` | Nothing enforced any of this on push |
| 6 | `/health` reports the malware scanner and Redis state | `modules/misc/misc.module.ts` | Both are optional; optional must be visible |
| 7 | Paymob amount check made dialect-safe (`toNum`) | `modules/billing/billing.module.ts` | PostgreSQL returns Decimal where SQLite returns a number; the comparison produced NaN on PostgreSQL |

Suite total moved from 105 to 110 tests, green on SQLite and PostgreSQL.

