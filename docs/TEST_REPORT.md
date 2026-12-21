# TEST_REPORT — ZENTRIX CRM

All results below were produced by the commands shown, in this repository, on a disposable
database created and destroyed by the runner.

## Commands

The same suite runs on both databases. The runner owns the database lifecycle: it creates a
disposable database, applies the schema, seeds it, boots the compiled API, runs every suite over
HTTP, then drops it. Your development database is never touched.

```bash
cd apps/api
npm ci
npm run build                       # nest build (needed before either run)

# SQLite (default) — temp file, deleted at the end
npm test                            # same as: npm run test:sqlite

# PostgreSQL — creates and drops its own database on the server in the URL
TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5432/postgres" npm run test:postgres
# the URL may point at any database: the runner connects to it, then creates
# zentrix_test_<timestamp> and drops it afterwards (WITH FORCE).
# Equivalent flag form: npm test -- --database=postgresql

npm run typecheck

cd ../web
npm ci && npx tsc --noEmit && npx next build
```

Schema application differs by dialect on purpose: SQLite uses `prisma db push` (the dev schema has
no migration history), PostgreSQL uses `prisma migrate deploy`, so the committed migrations are
exercised on every run. The Prisma client is regenerated from the matching schema before each
run, and regenerated back to the SQLite schema afterwards.

## Results

| Suite | Tests | SQLite | PostgreSQL |
| --- | --- | --- | --- |
| Unit: parsers, money, email builders, TOTP, rate-limit storage | 10 | 10 passed | 10 passed |
| Authentication & account management | 9 | 9 passed | 9 passed |
| Two-factor authentication (incl. organization requirement) | 14 | 14 passed | 14 passed |
| Multi-tenant isolation | 9 | 9 passed | 9 passed |
| RBAC & privilege escalation (incl. platform audit) | 12 | 12 passed | 12 passed |
| Invitations | 7 | 7 passed | 7 passed |
| CRM workflows | 12 | 12 passed | 12 passed |
| Attachments and malware scanning | 14 | 14 passed | 14 passed |
| Billing & webhooks (Stripe and Paymob) | 16 | 16 passed | 16 passed |
| Plan limits & validation | 7 | 7 passed | 7 passed |
| **Total** | **110** | **110 passed** | **110 passed** |

PostgreSQL 19.0 was used for the verification run (`initdb` in a temporary cluster, `prisma migrate
deploy` applying both committed migrations, database dropped afterwards).

Builds: `nest build` clean; `next build` (Next.js 16.5.3 / React 19.3.1) clean — 39 routes including
`/accept-invitation`.
Typecheck: `tsc --noEmit` clean in both apps.

The runner (`apps/api/test/run.ts`) uses a temporary SQLite file, applies the schema with
`prisma db push`, seeds demo data, spawns the compiled API on port 4100, waits for
`/health/live`, runs every suite over real HTTP, then kills the server and deletes the database.
The development database is never touched.

## What the suites assert

**Authentication** — unauthenticated access rejected; identical login errors for wrong password
and unknown email; HttpOnly + SameSite cookie; registration provisions org + workspace + trial;
duplicate email and unknown fields rejected; password change revokes other sessions; reset tokens
single use and generic responses; logout revokes; onboarding cannot create a second organization.

**Tenant isolation** — read/update/delete of foreign leads, contacts, companies, deals, tasks and
memberships all 404; bulk assign/delete cannot match foreign ids; foreign `companyId`,
`contactId`, `ownerId`, `assigneeId`, `teamLeadId`, `relatedDealId` rejected on create and update;
no foreign rows in lists, search, CSV exports, dashboards, invoices, payment methods or AI
conversations; notifications cannot target a foreign user.

**RBAC** — viewer read-only; sales rep cannot delete; manager cannot change organization settings
or delete the organization; a member cannot promote themselves or anyone else beyond their own
permissions; foreign role ids rejected; a custom role named "Owner" gets no bypass; an admin
cannot grant permissions it lacks; last Owner cannot be demoted or removed; super-admin routes
closed to organization owners.

**Invitations** — public lookup leaks nothing; a new user accepts and is signed in with the
invited role; replay returns 410; revoked returns 410; an existing account must present its own
password; duplicate and already-member invitations refused; unknown or foreign roles refused.

**CRM workflows** — lead create/update/convert with duplicate guard and 2-decimal money;
double conversion blocked; deal stage moves, won/lost transitions and `lostAt` clearing; foreign
stage rejected; overdue task detection and completion/reopen; assignment notification received
and marked read; calendar rejects inverted and invalid dates; analytics internally consistent
(stage counts equal the deal list, active deals equal the open deals); CSV formula injection
neutralised; soft-deleted records hidden while relations survive; CSV import through the payload
shape the UI sends.

**Billing** — public plan catalogue; subscription usage/limits; sandbox change labelled; custom
plan not self-activatable; downgrade below current seats refused; webhook rejects missing, forged
and stale signatures; a signed checkout event activates the plan for that organization only;
replay is idempotent; `invoice.paid` creates a tenant-scoped invoice with cents converted;
sandbox payment method add/set-default/remove; cancellation recorded without affecting another
tenant.

**Plan limits & validation** — starter seats capped at 3 including pending invitations; accepting
an invitation does not double-count the seat; workspaces capped; unknown fields, bad enums,
out-of-range values, oversized strings and invalid emails/dates rejected; pagination clamped;
search requires a CRM view permission; AI usage counted per month and the mode reported honestly.

## Dialect differences found and handled

These are the places where SQLite and PostgreSQL genuinely differ. None is skipped: each is
handled in code and guarded by a test that runs on both.

| Difference | Handling | Guard |
| --- | --- | --- |
| `contains` is case-insensitive on SQLite, case-sensitive on PostgreSQL | `ciContains()` adds `mode: 'insensitive'` on PostgreSQL only | `workflows.test.ts` "search is case-insensitive on this database dialect" — fails on PostgreSQL without the fix |
| Prisma `Decimal` serialises to a JSON **string**; SQLite has no Decimal so it is a number | `DecimalSerializerInterceptor` converts Decimal to a JSON number, so the API contract is identical on both | every money assertion in `workflows.test.ts` / `billing.test.ts` (e.g. `15000.56`, `468`) |
| `PRAGMA foreign_keys` is SQLite-only and throws on PostgreSQL | `PrismaService` runs it only when `isPostgres()` is false | the PostgreSQL run boots the API at all |
| Money arithmetic differs (`number` vs `Decimal` object) | `toNum()` / `round2()` / `sumMoney()` everywhere; no raw arithmetic on money fields | unit suite + billing/analytics assertions |
| Schema management | SQLite `db push`; PostgreSQL `migrate deploy` with committed migrations | the PostgreSQL run applies both migrations from empty |
| Unique-violation and FK error codes | Prisma maps them to `P2002`/`P2025` identically | duplicate-email and duplicate-invite tests |

One real harness defect was found and fixed during this work: the webhook secret the tests signed
with could diverge from the one the API verified with when a local `.env` was present (the API
loaded `.env`, the tests read their own default). The suite now shares a single constant from
`test/lib.ts`, so the two sides cannot disagree.

## Not tested (and why)

| Area | Reason |
| --- | --- |
| Live Stripe checkout | no Stripe account/keys in this environment; the request-building and signature paths are exercised with locally signed payloads |
| Live SMTP / Resend delivery | no provider credentials; the message builders are unit tested and the console provider path is exercised by the invitation tests |
| Live Paymob API calls (auth token, order, payment key) | need real Paymob credentials; the HMAC, callback, amount/currency and idempotency paths are tested offline |
| A real clamd with a real signature database | no clamd is installed in this environment. The scanner client, the INSTREAM protocol, the verdict handling and the quarantine path are tested against a stand-in daemon the runner starts; only the signature database is fake |
| Redis server behaviour under a real Redis | no Redis server here; the unreachable case and the no-Redis case are tested, and the RESP client is exercised only against the failure path |
| Socket.IO multi-instance fan-out | needs a Redis adapter and two instances; not attempted |
| The GitHub Actions workflow itself | written and reasoned through, never executed on a GitHub runner (see CI below) |
| Real OpenAI responses | no API key; the local mode and quota paths are tested, the provider call is not |
| Email delivery | no provider configured |
| Load / performance | not measured; pagination and row caps are in place |
| Socket.IO live delivery | the handshake and room-scoping logic is reviewed, but no socket client test is included |

## Malware scanning

Uploads are scanned between storage and record creation. The client speaks clamd's INSTREAM protocol
over TCP; the scanner is selected by `MALWARE_SCANNER` (`clamd` or `none`).

- With `clamd`, the runner starts a stand-in daemon that implements INSTREAM and knows exactly one
  signature (the EICAR test string). The client under test is the production client.
- A flagged upload returns 422 `FILE_INFECTED`, is moved to a `quarantine/` prefix, is never attached
  to the deal, and cannot be downloaded (the test downloads the quarantine id and expects 404).
  Removing the `scanStatus === 'INFECTED'` check from the download path makes that test fail.
- A scan that cannot complete fails the upload (503) instead of accepting the bytes.
- With `MALWARE_SCANNER=none`, files are stored as `UNSCANNED`, the upload response says so, and
  `/health` reports `malwareScanner: { scanner: "none", configured: false }`. Nothing pretends to
  have scanned anything.

## Continuous integration

`.github/workflows/ci.yml` runs three jobs on every push and pull request:

| Job | What it runs |
| --- | --- |
| API suite (SQLite) | `npm ci`, `prisma generate`, `nest build`, `tsc --noEmit`, `npm test`, `npm audit --omit=dev --audit-level=high` |
| API suite (PostgreSQL) | the same build, then `npm run test:postgres` against a `postgres:16` service container (the runner creates and drops its own database, so it needs `CREATEDB`) |
| Web build | `npm ci`, `tsc --noEmit`, `next build` |

Which parts were executed here and which were only reasoned: every command in the workflow is a
command that ran in this repository and passed (both suites, both builds, typecheck, audit). The
GitHub-specific parts — the `postgres:16` service container and its health check, `actions/checkout`
and `actions/setup-node` with npm caching, and the runner image — were not executed on GitHub from
this environment and are written from their documented behaviour.

## Dependency audit

`npm audit --omit=dev` at the time of the repair:

- **apps/api:** 12 advisories (6 high, 6 moderate) — all inherited from the NestJS 10 line
  (`body-parser`, `qs`, `file-type`, `lodash`/`js-yaml` via Swagger). Unused `multer` and `zod`
  were removed. Clearing the rest requires NestJS 11/12 (major).
- **apps/web:** **0 advisories.** Next.js was upgraded to 16.5.3 with React 19.3.1, and the unused
  `zod` dependency was removed. The critical Next 14 advisory is closed.
- **apps/api:** the remaining advisories are all in the NestJS 10 line (express 4 / body-parser,
  qs, Swagger's lodash/js-yaml). Clearing them means NestJS 11/12, a major upgrade that was not in
  scope; recorded in `AUDIT_REPORT_FINAL.md` section G.
