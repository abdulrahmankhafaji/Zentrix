# API_DOCUMENTATION — ZENTRIX CRM

Base path: `/api/v1`. Authentication: `zentrix_session` HttpOnly cookie (or `Authorization: Bearer <token>`).
Swagger UI: `/api/docs` (non-production only). Errors share one shape:

```json
{ "statusCode": 403, "code": "FORBIDDEN", "message": "…", "details": [], "requestId": "…" }
```

Every route requires a session unless marked **public**. `PERM` is the permission enforced by
`PermissionsGuard`; the system Owner role holds every permission.

## Auth

| Method | Path | PERM | Notes |
| --- | --- | --- | --- |
| POST | `/auth/register` | public (5/min) | creates user + organization + workspace + trial subscription, signs in |
| POST | `/auth/login` | public (10/min) | `{email,password,rememberMe?}`; identical error for unknown email |
| POST | `/auth/logout` | session | revokes the session |
| GET | `/auth/me` | session | profile, active org/workspace, role, permissions, organizations |
| POST | `/auth/forgot-password` | public (5/min) | always generic |
| POST | `/auth/reset-password` | public (10/min) | `{token,password}` single use |
| POST | `/auth/onboarding` | session | 409 if the account already belongs to an organization |
| POST | `/auth/switch-organization` | session | membership required |
| POST | `/auth/switch-workspace` | session | workspace must belong to the active org |
| PATCH | `/auth/profile` | session | `twoFactorEnabled` is rejected (no 2FA implemented) |
| POST | `/auth/change-password` | session | revokes other sessions |
| GET | `/auth/sessions` | session | own sessions |
| DELETE | `/auth/sessions/others` | session | revoke others |

## Organizations and workspaces

| Method | Path | PERM |
| --- | --- | --- |
| GET | `/organizations/current` | `organization.settings.view` |
| PATCH | `/organizations/current` | `organization.settings.update` |
| DELETE | `/organizations/current` | `organization.settings.delete` (archives, requires name confirmation) |
| GET | `/workspaces` | `workspace.view` |
| POST | `/workspaces` | `workspace.manage` (plan limit) |
| PATCH | `/workspaces/:id` | `workspace.manage` |

## Team, roles, invitations

| Method | Path | PERM |
| --- | --- | --- |
| GET | `/team/members` | `team.view` |
| PATCH | `/team/members/:id` | `team.manage` (role must belong to the org; no escalation; last owner protected) |
| DELETE | `/team/members/:id` | `team.manage` |
| GET/POST/DELETE | `/teams`, `/teams/:id` | `team.view` / `team.manage` |
| GET | `/roles` | `roles.view` |
| POST | `/roles` | `roles.manage` (only permissions the actor holds; reserved slugs rejected) |
| PATCH | `/roles/:id` | `roles.manage` |
| GET | `/invitations` | `invitations.view` |
| POST | `/invitations` | `invitations.create` (seat limit, duplicate guard; returns `inviteUrl`) |
| POST | `/invitations/:id/resend` | `invitations.resend` |
| POST | `/invitations/:id/revoke` | `invitations.revoke` |
| GET | `/invitations/lookup/:token` | **public** (20/min) |
| POST | `/invitations/accept` | **public** (10/min) — `{token,firstName?,lastName?,password}` |

## CRM records

| Method | Path | PERM |
| --- | --- | --- |
| GET | `/leads` | `leads.view` — `page,limit,search,status,source,priority,ownerId,sortBy,sortDir` |
| GET | `/leads/export` | `leads.export` (CSV, formula-neutralised) |
| GET | `/leads/:id` | `leads.view` (includes tasks, deals, last 25 activities) |
| POST | `/leads` | `leads.create` (plan limit, duplicate email 409) |
| PATCH | `/leads/:id` | `leads.update` |
| POST | `/leads/:id/convert` | `leads.update` + `contacts.create` (409 if already converted) |
| POST | `/leads/bulk-assign` | `leads.assign` |
| POST | `/leads/bulk-delete` | `leads.delete` |
| DELETE | `/leads/:id` | `leads.delete` (soft) |
| GET/POST/PATCH/DELETE | `/contacts`, `/contacts/:id`, `/contacts/export` | `contacts.*` (soft delete) |
| GET/POST/PATCH/DELETE | `/companies`, `/companies/:id` | `companies.*` (soft delete) |
| GET | `/pipelines` | `deals.view` |
| GET | `/deals` | `deals.view` (capped at 1000) |
| GET | `/deals/export` | `deals.export` |
| GET | `/deals/:id` | `deals.view` |
| POST | `/deals` | `deals.create` |
| PATCH | `/deals/:id` | `deals.update` |
| POST | `/deals/:id/move-stage` | `deals.move_stage` (stage must be in the deal's pipeline) |
| POST | `/deals/:id/mark-won` / `mark-lost` | `deals.move_stage` |
| POST | `/deals/:id/notes` | `deals.update` |
| DELETE | `/deals/:id` | `deals.delete` |

## Tasks and calendar

| Method | Path | PERM |
| --- | --- | --- |
| GET | `/tasks` | `tasks.view` — `status=OVERDUE` filters `dueAt < now AND status != COMPLETED`; each row carries `isOverdue` |
| POST | `/tasks` | `tasks.create` |
| PATCH | `/tasks/:id` | `tasks.update` |
| POST | `/tasks/:id/complete` | `tasks.complete` (toggles) |
| DELETE | `/tasks/:id` | `tasks.delete` |
| GET | `/calendar/events` | `calendar.view` |
| POST | `/calendar/events` | `calendar.create` (end must be after start) |
| DELETE | `/calendar/events/:id` | `calendar.delete` |

## Activity, notifications, analytics

| Method | Path | PERM |
| --- | --- | --- |
| GET | `/activities` | `activities.view` |
| GET | `/activities/export` | `activities.export` |
| GET | `/notifications` | `notifications.view` (`tab=unread|MENTIONS|TASKS|DEALS|SYSTEM`) |
| POST | `/notifications/:id/read`, `/notifications/read-all` | `notifications.manage` |
| DELETE | `/notifications/:id` | `notifications.manage` |
| GET | `/analytics/dashboard?range=7d|30d|90d|1y` | `dashboard.view` — returns `metrics`, `trends`, `revenueSeries`, `stageSummary`, `topPerformers`, `definitions` |
| GET | `/analytics/sales-reports?range=…` | `analytics.view` |
| GET | `/analytics/performance` | `analytics.view` |

## AI assistant

| Method | Path | PERM |
| --- | --- | --- |
| GET | `/ai/conversations` | `ai.use` — includes `usage {used,limit,period}`, `aiMode` |
| GET | `/ai/conversations/:id` | `ai.use` |
| POST | `/ai/conversations` | `ai.use` |
| POST | `/ai/conversations/:id/messages` | `ai.use` (monthly quota, 2000-char input) |
| POST | `/ai/insights` | `ai.use` |
| POST | `/ai/feedback` | `ai.use` (`up`/`down`) |
| DELETE | `/ai/conversations/:id` | `ai.use` |

## Billing

| Method | Path | PERM |
| --- | --- | --- |
| GET | `/billing/plans` | **public** |
| GET | `/billing/subscription` | `billing.view` — usage, limits, `billingEnabled`, `sandboxPlanChanges`, `nextPayment` |
| POST | `/billing/change-plan` | `billing.manage` — with a provider returns `{requiresPayment, checkoutUrl}`; sandbox returns a labelled change; otherwise 403 |
| POST | `/billing/cancel` | `billing.manage` |
| GET | `/billing/invoices` | `billing.view` |
| GET | `/billing/payment-methods` | `billing.view` |
| POST | `/billing/payment-methods/setup` | `billing.manage` (sandbox only) |
| POST | `/billing/payment-methods/:id/default` | `billing.manage` |
| DELETE | `/billing/payment-methods/:id` | `billing.manage` |
| POST | `/webhooks/stripe` | **public**, signature required (200 on success, 400 on invalid signature) |

## Data management, search, misc, platform admin

| Method | Path | PERM |
| --- | --- | --- |
| GET | `/data-management/imports` | `data.import` |
| POST | `/data-management/imports` | `data.import` — `{entityType, fileName, csvContent}` or `{entityType, rows[]}`, 500-row cap, lead plan limit |
| GET | `/search?q=` | session + at least one of `leads.view|contacts.view|companies.view|deals.view|tasks.view` |
| GET | `/health`, `/health/live`, `/health/ready` | **public** |
| POST | `/contact-requests` | **public** (5/min) |
| GET | `/super-admin/dashboard` | platform admin |
| GET | `/super-admin/organizations` | platform admin |
| PATCH | `/super-admin/organizations/:id/status` | platform admin (ACTIVE/TRIAL/SUSPENDED/ARCHIVED) |
| GET/POST/PATCH | `/super-admin/plans`, `/super-admin/plans/:id` | platform admin |

## Pagination and errors

List endpoints accept `page` (≥1) and `limit` (1–100, default 20) and return
`meta {page, limit, total, totalPages, metrics?}`. Common status codes: 400 validation,
401 unauthenticated, 403 permission/plan limit, 404 not found or foreign tenant, 409 duplicate or
invalid state transition, 410 expired/revoked invitation, 429 rate limited.
