# Known Limitations & Sandbox Substitutes

This document transparently reports runtime substitutes and advisories encountered in the build sandbox:

1. **Database Engine Substitute (SQLite vs PostgreSQL)**:
   - The sandbox provides PostgreSQL 17 CLI clients only and no running Docker/PostgreSQL/Redis daemons.
   - Local live execution runs on SQLite (`apps/api/prisma/dev.db`) via `schema.prisma`.
   - The production PostgreSQL 17 schema is maintained alongside it at `apps/api/prisma/schema.postgresql.prisma` and wired into `infra/Dockerfile.api`.
2. **Payment Processing (Sandbox Tokenized Metadata)**:
   - Stripe keys are not configured. Billing mutations record invoices, subscription plan transitions, and PCI-safe tokenized metadata (`brand`, `last4`, expiry) locally — full card PAN and CVV are never accepted or stored.
3. **Email Delivery (SMTP Not Configured)**:
   - Password reset and invitation endpoints hash tokens securely and return a non-enumerating success response; SMTP transport is optional via environment variables.
4. **AI Assistant Fallback Engine**:
   - Without an external LLM API key configured in `.env`, `POST /api/v1/ai/chat` runs a deterministic CRM-grounded fallback analyzer that inspects the caller's live isolated deals, leads, and overdue tasks. Responses explicitly display the active `Engine:` label.
5. **Redis / BullMQ**:
   - No Redis daemon is installed in the sandbox; notifications and jobs run in-process.
6. **Package Advisories Observed During Install**:
   - `next@14.2.28`: npm flagged a security advisory on Next 14.2.x; upgrade to latest patched Next 14/15 release in production CI.
   - `multer@1.4.5-lts.2` (transitive from NestJS platform-express): npm flagged 1.x deprecation/vulnerability warnings; monitor NestJS v11 / multer v2 upgrade.
   - `recharts@2.15.4`: npm noted v2 deprecation warning; migrate to v3 after React 19 upgrade.
   - `glob@10.4.5` / `node-abort-controller`: transitive deprecation notices from dependencies.
7. **Single-Turn Route Scope**:
   - All 38 core design screens are implemented and routed. Deep secondary actions (e.g., drag-reordering custom pipeline columns, real email OAuth sync, live Stripe webhooks) are stubbed or planned for v2.
