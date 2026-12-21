# BACKEND_ARCHITECTURE — ZENTRIX CRM API

## Module map

| Module | Responsibility |
| --- | --- |
| `database` | `PrismaService` (single client, SQLite PRAGMA only on SQLite) |
| `common/guards` | `AuthGuard` (session → `req.auth`), `PermissionsGuard` (default deny) |
| `common/services` | `TenantRefsService` (reference validation), `PlanLimitsService` (entitlements), `BillingProviderService` (Stripe checkout + signature) |
| `common/utils` | scrypt hashing, opaque tokens, CSV escaping, pagination, cookie options, money helpers, dialect helpers, throttle config |
| `config` | `validateEnv()` — fail-fast production configuration |
| `auth` | register, login, logout, me, password reset, profile, sessions, org/workspace switching, onboarding |
| `organizations` / `workspaces` | tenant settings and workspace management |
| `team` | members, roles/permissions, invitations (create/resend/revoke/lookup/accept), teams |
| `leads` / `contacts` / `companies` | CRM records, duplicate rules, conversion |
| `pipelines` | pipelines, stages, deals, Kanban ordering, stage transitions, notes |
| `tasks` | tasks (with derived overdue state) and calendar events |
| `activities` | audit log read/export (`AuditService` writes) |
| `notifications` | notification inbox + Socket.IO gateway |
| `analytics` | dashboard, sales reports, performance — computed from stored records |
| `ai` | assistant conversations, OpenAI or local mode, quota |
| `billing` | plans, subscription, invoices, payment methods, Stripe webhook |
| `data-management` | CSV import jobs |
| `super-admin` | platform metrics, organizations, plans |

## Request flow

1. `ThrottlerGuard` — per-IP rate limit (global + per-route overrides).
2. `AuthGuard` — reads the `zentrix_session` cookie (or `Authorization: Bearer`), hashes it,
   loads the session with user → active membership → role → permissions, and builds `req.auth`.
   Tenant, workspace, role and permissions come from the database, never from the request.
3. `PermissionsGuard` — checks `@RequireSuperAdmin` / `@RequirePermissions` metadata. No
   metadata means "any authenticated member"; every route declares its permissions.
4. `ValidationPipe` — whitelist + reject unknown fields + type coercion.
5. Controller → service → Prisma. Services validate tenant references before writing.
6. `AllExceptionsFilter` — one error shape, request id, no stack traces in responses.

## Authentication and tenant resolution

Sessions are opaque tokens (`randomBytes(32)`), stored as SHA-256 hashes with expiry and
revocation. `Session.activeOrgId`/`activeWorkspaceId` hold the current context; switching
organizations is only allowed to an ACTIVE membership. A workspace is re-verified against the
active organization on every request.

## Authorization model

Permissions are rows (`Permission` ↔ `RolePermission` ↔ `Role` ↔ `OrganizationMembership`).
Five system roles are provisioned per organization: owner (all permissions), admin (all except
organization deletion), sales_manager, sales_rep, marketing_manager, viewer. Custom roles can be
created by anyone holding `roles.manage`, but only with permissions the actor already holds.

## Data access patterns

- Every tenant-owned query filters `organizationId`; `findFirst` + explicit 404 for foreign ids
  so cross-tenant probing cannot distinguish "exists elsewhere" from "does not exist".
- Soft delete (`deletedAt`) on leads, contacts and companies; all reads and aggregates filter it.
- Writes that span records use `$transaction` (registration provisioning, lead conversion,
  password reset, role permission replacement, invitation acceptance).
- Money is written through `round2()` and read through `toNum()`, so the SQLite `Float` dev
  schema and the PostgreSQL `Decimal(14,2)` schema behave identically.

## Jobs, events and integrations

- No queue or scheduler is used. Overdue tasks are derived at read time rather than mutated by a
  background job, which removes a whole class of idempotency bugs.
- Socket.IO emits `deal:updated`, `deal:deleted` and `notification:new` to tenant/user rooms.
- Stripe: outbound Checkout Session creation via `fetch`; inbound webhooks verified and applied
  idempotently.
- OpenAI: outbound `fetch` with timeout; local rule-based mode otherwise.
- Email: no provider; invitation links are returned to the inviter instead of pretending to send.

## Configuration

All configuration is environment-based and validated at boot (`src/config/env.validation.ts`).
Optional integrations degrade explicitly (billing refuses paid changes, AI labels local mode,
invitations surface the link) rather than silently succeeding.
