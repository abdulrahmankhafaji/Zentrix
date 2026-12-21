# DATABASE_DOCUMENTATION — ZENTRIX CRM

## Schemas

| File | Provider | Use |
| --- | --- | --- |
| `apps/api/prisma/schema.prisma` | SQLite | local development and the automated test runner |
| `apps/api/prisma/schema.postgresql.prisma` | PostgreSQL 17 | production; money columns are `Decimal(14,2)` |
| `apps/api/prisma/migrations/20261221000000_init/migration.sql` | PostgreSQL | baseline migration (39 tables) |

The two schemas are identical except the datasource provider and the money column types, so the
same application code runs against both. SQLite has no `Decimal`, which is why money is `Float`
in the development schema; the code never does arithmetic on a money value directly
(`toNum()` / `round2()` in `common/utils/money.util.ts`).

## Entities and tenant ownership

Every tenant-owned table carries `organizationId` and is only read or written through a filter
on it.

| Entity | Tenant owner | Notes |
| --- | --- | --- |
| `User` | platform-level | may belong to several organizations |
| `Organization` | root tenant | `status`: ACTIVE / TRIAL / SUSPENDED / ARCHIVED |
| `OrganizationMembership` | organization | `@@unique([organizationId, userId])`; `roleId` must belong to the same organization (enforced in the service) |
| `Role` / `RolePermission` | organization | `@@unique([organizationId, slug])` — a role slug cannot be duplicated inside a tenant |
| `Workspace` | organization | `@@unique([organizationId, slug])` |
| `Company`, `Contact`, `Lead` | organization | soft delete via `deletedAt` |
| `Pipeline` / `PipelineStage` | organization via pipeline | a deal's stage must belong to the deal's pipeline |
| `Deal`, `DealNote`, `DealAttachment` | organization | `Deal.companyId`, `primaryContactId`, `ownerId` validated in the service |
| `Task`, `CalendarEvent` | organization | assignee must be an ACTIVE member |
| `ActivityLog` | organization | append-only: no update/delete endpoint exists |
| `Notification` | organization | recipient must be an ACTIVE member |
| `Invitation` | organization | token stored as SHA-256 hash only |
| `Subscription`, `Invoice`, `PaymentTransaction`, `PaymentMethod` | organization | provider ids stored, never card data |
| `AIConversation`, `AIMessage`, `SavedInsight`, `UsageRecord` | organization | conversations also scoped to the user |
| `FileAsset`, `ImportJob` | organization | no upload endpoint yet |
| `ContactRequest`, `WebhookEvent`, `SubscriptionPlan`, `Permission` | platform-level | plans and permissions are global |

## Constraints and indexes added in this repair

- `Role @@unique([organizationId, slug])` — blocks duplicate role slugs (a previous escalation path).
- `Contact.deletedAt`, `Company.deletedAt` + `@@index([organizationId, deletedAt])`.
- `@@index([organizationId, email])` on `Lead` and `Contact` (duplicate detection, lookup).
- `@@index([organizationId, email, status])` on `Invitation`.

## Money

`Decimal(14,2)` in PostgreSQL for `Deal.value`, `Lead.estimatedValue`, `Company.annualRevenue`,
`Team.revenueTarget`, `Team.currentRevenue`, `Invoice.amount`, `PaymentTransaction.amount`,
`SubscriptionPlan.monthlyPrice`, `SubscriptionPlan.annualPrice`. All writes pass through
`round2()`; all arithmetic and comparisons pass through `toNum()`.

## Referential actions

- Tenant roots cascade (`Organization` → its records) because deleting a tenant must delete its
  data.
- Cross-record links are `SetNull` (`Deal.companyId`, `Task.assigneeId`, `Contact.companyId`, …)
  so removing a person or a company never silently deletes closed business records.
- `DealNote`, `DealAttachment`, `AIMessage`, `RolePermission`, `TeamMember` cascade with their
  parent because they have no meaning alone.

## Migrations and backups

Development: `prisma db push` (disposable database).

Production:
```bash
# generate the client from the production schema
npx prisma generate --schema prisma/schema.postgresql.prisma
# apply the committed baseline migration
npx prisma migrate deploy --schema prisma/schema.postgresql.prisma
```
The baseline was generated with
`prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.postgresql.prisma --script`
and regenerating it produces no differences. Any future schema change must be a new forward
migration, never an edit of the baseline.

Backup/recovery: `pg_dump -Fc` before every migration, restore with `pg_restore`; verify on a
disposable database first. No destructive statement (`DROP`, `TRUNCATE`, `db push --force-reset`)
is part of the deployment path.
