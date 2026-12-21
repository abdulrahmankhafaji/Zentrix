# Security Verification Checklist

- [x] HttpOnly `zentrix_session` cookie (not localStorage JWT).
- [x] Server-side password hashing (scrypt/bcrypt utility in `security.util.ts`).
- [x] Strict tenant scoping (`organizationId`) enforced on all CRM CRUD and analytics queries.
- [x] Cross-tenant IDOR verified (`Org A` requesting `Org B` lead returns `404`).
- [x] RBAC enforcement verified (`Viewer` calling `POST /leads` returns `403`).
- [x] Platform Admin separation verified (`Org Owner` calling `/super-admin/dashboard` returns `403`).
- [x] CSV export formula neutralization (`=`, `+`, `-`, `@` prefixed cleanly via `csvEscape`).
- [x] Helmet security headers & explicit CORS origin allowlist (including `.e2b.app` preview origin).
- [x] Global `ValidationPipe` with whitelist stripping unknown fields.
- [x] Non-enumerating forgot-password endpoint and single-use hashed invitation tokens.
- [x] Transactional lead conversion (`$transaction`) blocking duplicate conversion (`409`).
- [x] PCI-safe billing schema — zero PAN/CVV fields stored.
- [x] No production secrets committed; `.env.example` documents required keys.
