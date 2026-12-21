# AUDIT_REPORT_INITIAL — ZENTRIX CRM

Scope: the repository supplied as `zentrix-crm.zip` (Next.js 14 App Router + NestJS 10 +
Prisma + SQLite/PostgreSQL). This report records what was found **before** any repair, as
required by Phase 1 of the brief.

## 1. Repository and detected stack

| Area | Detected |
| --- | --- |
| Frontend | Next.js 14.2.28, React 18.3.1, TypeScript 5.6, Tailwind 3.4, TanStack Query 5, Recharts, dnd-kit, next-themes, socket.io-client |
| Backend | NestJS 10.4, TypeScript 5.6, class-validator/class-transformer, helmet, cookie-parser, Swagger (non-production only), @nestjs/throttler 6 |
| Database | Prisma 5.22 — `prisma/schema.prisma` (SQLite, dev) and `prisma/schema.postgresql.prisma` (PostgreSQL 17, production). No `migrations/` directory existed. |
| Realtime | Socket.IO gateway (`notifications.gateway.ts`) |
| Payments | Stripe webhook endpoint + sandbox plan switching (no provider client) |
| AI | `ai.module.ts` — local rule-based answers only; `OPENAI_API_KEY` was read but never used to call a provider |
| Deployment | `docker-compose.yml` (postgres, redis, api, web), `infra/Dockerfile.api`, `infra/Dockerfile.web` |
| Tests | one hand-written script `apps/api/test/integration.ts` (10 checks), no unit or integration framework |

Structure: 116 files, ~12,900 lines. Backend is 20 single-file Nest modules (~3,600 lines);
frontend is 38 App Router pages. `packages/shared` is referenced by the root README but does
not exist in the archive.

## 2. Build and run status at audit time

| Check | Result |
| --- | --- |
| `npm ci` in apps/api, apps/web | OK (the committed `node_modules` in the archive was incomplete and had to be reinstalled) |
| `prisma db push` + `prisma db seed` | OK |
| `nest build`, `next build` | OK |
| `test/integration.ts` | 10/10 passed |
| `npm audit --omit=dev` | api: 13 advisories (7 high); web: 3 advisories (1 critical — Next 14.2.28) |

## 3. Critical findings (P0)

1. **Cross-tenant reference injection.** `ownerId`, `companyId`, `primaryContactId`,
   `assigneeId`, `relatedLeadId`, `relatedDealId`, `teamLeadId` and workspace
   `defaultPipelineId` were written straight from the request body. Organization A could
   attach Organization B's company/contact/user to its own records, and a lead assignment
   could push Organization A's lead data into an Organization B user's notification inbox
   (`NotificationsService.createNotification` did not check membership).
2. **Privilege escalation through membership PATCH.** `PATCH /team/members/:id` accepted any
   `roleId` without checking it belonged to the organization, and a member holding
   `team.manage` could set their own role to Owner. `Role` had no unique constraint on
   `(organizationId, slug)`, so a role named "Owner" could be created; `PermissionsGuard`
   returned `true` for any role whose slug was `owner`.
3. **Billing could be bypassed.** `POST /billing/change-plan` activated any paid plan with no
   payment. The Stripe webhook checked that `stripe-signature` existed but never verified the
   HMAC, so a forged payload was accepted and recorded.
4. **No plan enforcement.** Seat, workspace, lead and AI limits were displayed in the UI and
   never checked server-side.

## 4. High findings (P1)

- **Tenant-scoped search was case-sensitive on PostgreSQL** (SQLite `contains` is
  case-insensitive, PostgreSQL's is not), so production search silently returned fewer rows.
- **`PrismaService` ran `PRAGMA foreign_keys = ON` on every connection**, which throws on
  PostgreSQL: the API could not boot against a production database.
- **No migrations** — only `db push`; deployments had no reproducible, ordered schema history.
- **CORS trusted any `*.e2b.app` origin** and the Socket.IO gateway used `origin: true` with
  credentials.
- **No per-route rate limiting** on login, register, password reset, invitation acceptance or
  the public contact form (only a 240 req/min global ceiling).
- **Session cookie** was `Secure` only when `COOKIE_SECURE=true`; in production the default
  left it over plain HTTP.
- **Invitations dead-ended**: no accept endpoint existed, so an invited user could never join.
- **Data Management was broken**: the UI posted `{entity, csvContent}` while the API required
  `{entityType, fileName, rows[]}`, so every import failed with 400.
- **Overdue tasks never appeared**: `status: 'OVERDUE'` was read by metrics but never set; the
  dashboard's "overdue" count was structurally always 0.
- **Contacts and companies were hard-deleted**, breaking historical links that deals rely on.
- **Money used `Float`** in both schemas (SQLite cannot represent Prisma `Decimal`).
- **`twoFactorEnabled` was writable** through the profile endpoint with no second factor
  implemented anywhere.

## 5. Medium / low findings (P2–P4)

- Analytics contained fabricated data presented as real: a 12-month revenue curve built from a
  hardcoded multiplier array, a weekly revenue split from fixed percentages, `dealsWon:
  Math.max(1, ...)` per team, `avgSalesCycleDays: 18.5`, and super-admin `churnRate: 2.4` with
  invented growth series.
- AI request quota counted every request ever made (`periodStart: now`), never reset monthly,
  and `mode` claimed `OPENAI` when a key was present without ever calling the provider.
- `GET /search` had no permission requirement.
- `completeOnboarding` created a brand-new organization on every call, duplicating an
  organization for users who already had one.
- No audit entries for contact/company/deal deletion, member removal, invitation revoke,
  billing cancellation or platform-admin actions.
- `forbidNonWhitelisted` was `false`, so unknown body fields were silently dropped.
- Unused dependencies: `multer` and `zod` (no upload module, no zod usage).
- No request-id correlation in logs, no structured logger, no graceful shutdown hook.
- Platform-level audit trail absent (no table for platform admin actions).

## 6. Risks requiring human confirmation

- Which payment provider and region (Stripe vs Paymob) the product will actually use.
- Whether email delivery is required for invitations/reset (no provider configured).
- Whether the Next.js 14 → 16 upgrade should happen now (major framework migration).
- Object storage provider for attachments (models exist, no upload endpoint).

## 7. Prioritised repair plan

1. P0: tenant reference validation everywhere, notification membership check, role/privilege
   escalation, billing activation and webhook signature verification.
2. P1: plan limits, migrations, PostgreSQL compatibility, CORS/socket origins, per-route rate
   limits, secure cookies, invitation acceptance, import contract, overdue tasks, soft delete.
3. P2: real analytics, honest AI modes, audit coverage, onboarding guard, permission on search.
4. P3: frontend contract fixes, invitation link surfacing, real trend labels.
5. P4: dependency review, structured logging, documentation.
