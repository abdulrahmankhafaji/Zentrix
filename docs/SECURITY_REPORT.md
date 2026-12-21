# SECURITY_REPORT — ZENTRIX CRM

Verified by code inspection and by the automated suites in `apps/api/test/suites/`.

## A. Authentication

| Control | Status |
| --- | --- |
| Password hashing | scrypt (N=16384, r=8, p=1, 64-byte key) with a per-password salt, constant-time comparison |
| Password in transit/storage | never stored or logged in plaintext; hashes only |
| Account enumeration on login | identical error and comparable timing (a dummy hash is verified for unknown emails) |
| Session model | opaque 32-byte token, only its SHA-256 hash stored; `expiresAt`, `revokedAt`, `lastSeenAt` |
| Cookie | `HttpOnly`, `SameSite=Lax`, `Secure` by default in production, `Path=/` |
| Logout | revokes the session row |
| Password change | revokes all other sessions of the account |
| Password reset | 24-byte random token, hashed at rest, single use, 1 hour expiry, revokes sessions on use, generic response |
| Email verification | model exists; no provider configured, so not implemented (documented) |
| Brute force | per-IP throttles: login 10/min, register 5/min, forgot 5/min, reset 10/min, invite accept 10/min; global 240/min |
| Sensitive changes | password change requires the current password |
| JWT | not used; there is no token signing key to mis-validate |
| Client-supplied identity | ignored: tenant, role and permissions come from the session row and membership at request time |

## B. Authorization and RBAC

- `AuthGuard` is global; `@Public()` is explicit and rare (health, login, register, reset,
  plans, invitation lookup/accept, contact form, Stripe webhook).
- `PermissionsGuard` is global and default-deny: a route without `@RequirePermissions` is
  reachable by any authenticated member, so every module declares its permissions explicitly.
- The Owner bypass now requires `roleIsSystem && roleSlug === 'owner'`; a custom role that is
  merely named "Owner" gets only the permissions granted to it (tested).
- A member cannot assign a role that carries permissions they do not hold, cannot assign a role
  from another organization, and cannot demote/remove the last Owner (tested).
- System roles: Owner permissions cannot be edited by anyone; other system roles only by an
  Owner.
- Permission changes, role creation, member changes, invitations, deletions and billing changes
  are written to the activity log.

## C. Multi-tenant isolation

Tenant identity is derived only from the session (`activeOrgId` → verified membership). The
client never supplies it. Every tenant-owned query filters on `organizationId`.

Server-side reference validation (`TenantRefsService`) covers: `ownerId`, `assigneeId`,
`teamLeadId` (must be an ACTIVE member), `companyId`, `contactId`, `leadId`, `dealId`,
`pipelineId`, `stageId` (must belong to the deal's pipeline), `workspaceId`, `roleId`. Deal →
contact consistency is also validated (a contact must belong to the deal's company).

Tested paths (`tenant-isolation.test.ts`): read, update, delete, bulk assign/delete, stage
move, task completion, membership removal, search, dashboard metrics, CSV export, invoices,
payment methods, AI conversations and notification delivery. Every attempt is rejected and no
foreign data appears in a body, count or export.

Socket.IO: the handshake requires a valid session, joins `org:<id>` and `user:<org>:<user>`
rooms only for a verified membership, and refuses suspended/archived organizations. CORS uses
the same explicit origin allowlist as REST.

## D. Input validation and injection

- Global `ValidationPipe` with `whitelist` and `forbidNonWhitelisted` — unknown fields are a 400.
- Enumerations (`status`, `priority`, `type`, `billingCycle`, `eventType`, …) use `@IsIn`.
- Every string has `@MaxLength`; money/probability have `@Min`/`@Max`; dates use `@IsDateString`.
- Pagination is clamped (page ≥ 1, limit ≤ 100); deal lists are capped at 1000 rows; exports at 5000.
- Prisma parameterises every query; the only raw SQL is `SELECT 1` (health) and the SQLite PRAGMA.
- Search/sort fields are allowlisted (`LEAD_SORT_ALLOWLIST`), never interpolated.
- CSV export neutralises formula injection (`=`, `+`, `-`, `@`, tab, CR) and prefixes a quote.
- CSV import parses with a bounded RFC-4180 parser, caps rows at 500 and every field at 500 chars.
- No HTML rendering of user content in the API; the web app escapes by default (React).
- No URL-fetching feature, therefore no SSRF surface in the application code.

## E. API and infrastructure

- Helmet security headers, `x-powered-by` disabled, 1 MB body limit, CORS allowlist without
  wildcards, Swagger only outside production.
- Startup validation (`env.validation.ts`) refuses to boot in production without `DATABASE_URL`,
  `CORS_ORIGINS`, `COOKIE_SECURE=true`, with `ALLOW_DEV_SEED=true`, or with `PAYMENT_PROVIDER=stripe`
  missing its keys.
- Errors are returned in one shape with a request id; stack traces are logged server-side only.
- Audit log records actor, tenant, action, entity, summary, IP; no passwords or tokens.
- Docker: non-root images (`infra/Dockerfile.*`), Postgres and Redis are only exposed on the
  compose network in production (remove the published ports).

## F. Billing security

- Plan activation never trusts the client: with a provider configured, the API returns a
  Checkout URL and the subscription changes only on a verified webhook.
- Webhook signature: HMAC-SHA256 over `timestamp.rawBody`, timing-safe compare, 5-minute
  tolerance, idempotent by event id; a failure removes the idempotency marker so a genuine retry
  can be processed.
- Amounts are read from the provider payload (cents → two decimals), never from the request.
- Raw card data is never accepted or stored; sandbox payment methods store brand/last4 only and
  are refused when a real provider is configured.
- Invoice and payment-method reads are tenant scoped.
- Plan limits (seats, workspaces, leads, AI requests) are enforced on the server.

## G. AI security

- The OpenAI key is read server-side only and never returned in any response or bundle.
- Context is assembled from the caller's organization after authorization; no cross-tenant rows.
- The system prompt marks the CRM summary as untrusted data, forbids following instructions
  found in it, forbids echoing it verbatim and forbids claiming mutations.
- AI output never executes database writes; the assistant returns text only.
- 25-second timeout, 600-token cap, 2000-character input cap, monthly usage quota per plan.
- Every message is stored with its mode (`OPENAI` / `DEMO_LOCAL`) so a local answer is never
  presented as a model answer.

## Known gaps

- No 2FA implementation (`Organization.require2FA` exists but is not enforced).
- No email verification flow.
- No malware scanning for future uploads (no upload endpoint yet).
- Redis is not used for rate limiting, so throttling is per-instance (in-memory) unless the app is
  run as a single instance.
- Platform-admin actions are recorded in `PlatformAuditLog` (append-only); the log has no UI yet.
