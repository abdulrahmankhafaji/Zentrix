# ZENTRIX CRM — Architecture Overview

## Monorepo Layout
- `apps/web` — Next.js 14 App Router client (`:3000`). Proxies `/api/v1/*`, `/api/docs`, and `/socket.io/*` to `apps/api` so preview/browser clients use same-origin relative URLs.
- `apps/api` — NestJS 10 REST + Socket.IO server (`:4000`, global prefix `/api/v1`).
- `apps/api/prisma` — `schema.prisma` (SQLite local sandbox) and `schema.postgresql.prisma` (PostgreSQL 17 production variant) covering 37 models.
- `infra/` — `Dockerfile.api` and `Dockerfile.web` (alongside root `docker-compose.yml`).

## Multi-Tenancy & Auth Flow
1. Login sets an HttpOnly session cookie (`zentrix_session`) backed by hashed session records in SQLite/PostgreSQL.
2. `AuthGuard` verifies session validity and resolves active `organizationId` and `isPlatformAdmin`.
3. Every tenant query scopes explicitly by `organizationId` — cross-tenant reads return `404` rather than leaking record existence.
4. `PermissionsGuard` enforces RBAC permissions (Owner, Admin, Sales Manager, Sales Rep, Marketing Manager, Viewer, custom roles).
5. `/super-admin/*` strictly requires `isPlatformAdmin === true` — tenant owners receive `403`.

## Frontend Internationalization (EN ↔ AR RTL)
- Default locale is English (`dir="ltr"`, `lang="en"`, font `Inter`).
- `LanguageToggle` flips `document.documentElement.dir = 'rtl'`, `lang = 'ar'`, swaps font stack to `IBM Plex Sans Arabic`, persists selection to `localStorage['zentrix-lang']`, and translates UI strings via `useI18n()`.
- CSS uses logical Tailwind properties (`ps-*`, `pe-*`, `ms-*`, `me-*`, `start-*`, `end-*`, `text-start`, `text-end`).
