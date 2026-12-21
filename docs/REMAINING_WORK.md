# REMAINING_WORK — ZENTRIX CRM

State at handover: **110 automated tests green on both SQLite and PostgreSQL**, both production
builds clean (NestJS 12 / Next.js 16.5.3 / React 19.3.1), `npm audit --omit=dev` clean, and
everything runs locally with no external service configured. What is genuinely left is in
sections 1–3.

### Also done after the previous handover

- **NestJS 12 upgrade** (express 5, swagger 12, throttler 6.8): both suites on both databases,
  both builds, typecheck, and a live boot against PostgreSQL. Checked specifically: the global
  prefix (`/api/v1`), the exception filter shape, cookie auth, the throttler (429 after the limit),
  and Swagger (`/api/docs` and `/api/docs-json` both serve).
- **Malware scanning** on uploads with a real clamd INSTREAM client, quarantine and download
  refusal; no scanner configured means `UNSCANNED` and that is reported, never silently "scanned".
- **Organization-level 2FA** (`Organization.require2FA`): a member who has not enrolled gets a
  restricted session that can only enrol, then full access once enrolled.
- **CI**: `.github/workflows/ci.yml` runs both suites on both databases, both builds, typecheck and
  the production-dependency audit.

## Done in this round

### File attachments — done

- `POST /deals/:dealId/attachments` takes the raw body plus `X-File-Name` (no multipart parser, so
  no upload middleware to trust). Size limit `MAX_UPLOAD_BYTES` (413 on overflow), MIME decided by
  magic bytes rather than the client's `Content-Type`, storage key is a random uuid that never
  contains the client filename, SHA-256 checksum recorded.
- `StorageService` with two drivers selected at boot: `local` (disk under `STORAGE_LOCAL_DIR`) and
  `s3` (SigV4 signed requests, no SDK dependency).
- `GET /files/:id` resolves the file **through the caller's tenant**, so a guessed id from another
  organization is a 404, not a download. The response sets `Content-Disposition: attachment`,
  `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`.
- Deleting a file deletes the row and the stored object; deleting a deal removes every attachment
  it owns.
- Guarded by 11 tests, including one that fails if the tenant check in the download path is
  removed.

### Two-factor authentication — done

- TOTP (RFC 6238) implemented on `node:crypto`, verified against the RFC test vector.
- Enrolment (`/auth/2fa/setup`, password required) returns a secret, an `otpauth://` URL and ten
  recovery codes shown once and stored only as SHA-256 hashes. Nothing is enforced until
  `/auth/2fa/enable` proves the user can generate a code, so a failed enrolment cannot lock anyone
  out.
- **Login is genuinely blocked without the second factor:** a correct password on a 2FA account
  returns 401 with `code: "TWO_FACTOR_REQUIRED"`, sets no cookie and creates no session row. A
  test asserts exactly that, plus that a valid code (or an unused recovery code) does produce a
  session.
- Recovery codes are single use. Disabling requires the password *and* a valid code. Enable and
  disable both write an audit entry and send a security notice through `EmailService`.

### Redis — done, and still optional

- `RedisService` is a small RESP client over `node:net` (no new dependency). `RedisThrottlerStorage`
  keeps rate-limit counters in Redis when `REDIS_URL` is set and the server answers, and falls back
  to the in-process store on any error — mid-request, without a 500.
- `REDIS_URL` unset is the default and the path the whole suite runs on; `/health` reports
  `NOT_CONFIGURED` / `CONNECTED` / `UNREACHABLE` honestly instead of assuming.
- Tests cover: no Redis configured (counts in memory), an unreachable Redis (degrades and reports
  `UNREACHABLE`), and the health endpoint.

### Paymob — done behind the provider interface

- `PaymobProviderService`: auth token → order → payment key → iframe URL, with `fetch` only.
  `merchant_order_id` carries `org|plan|cycle`, so the callback needs no server-side session.
- `POST /webhooks/paymob` verifies Paymob's concatenated-parameter HMAC-SHA512 over the transaction
  fields in Paymob's order, before anything is read or written. The amount and currency must match
  the plan's price for that billing cycle, or the callback is rejected. A replayed transaction id is
  a no-op; a failed transaction is acknowledged and ignored.
- `PAYMENT_PROVIDER=paymob` now validates its environment at boot instead of being rejected as
  unimplemented.
- 5 tests cover valid signature, tampered signature, missing signature, underpayment, replay and a
  failed transaction.

**What is still unproven:** the three live Paymob API calls need real credentials and have never
been run against Paymob. The HMAC and callback handling are fully tested offline.

## 1. Deployment verification (cannot be done here)

- Staging run on PostgreSQL with real backups (restore rehearsed).
- Stripe test-mode purchase end to end (checkout → webhook → subscription active → invoice row).
- Load test on list/export endpoints.
- Concurrency tests for key/number allocation (invoice numbers, invitation tokens).
- Object storage credentials and a scanning service. Uploads are stored and served without any
  malware scan: add a scanner (ClamAV or a scanning API) before accepting files from untrusted
  users. The upload path has one place to hook it (`FilesService.uploadToDeal`).
- A real Redis server under load, and the Socket.IO Redis adapter for more than one API instance.
- A real clamd with an up-to-date signature database. The scanner client and quarantine path are
  tested against a stand-in daemon; production needs `MALWARE_SCANNER=clamd` and a reachable clamd,
  and until then every upload is marked `UNSCANNED`.

## 2. Smaller items

- Platform audit log UI in the super-admin console (API and table exist, screen does not).
- 2FA requirement enforcement at the organization level (`Organization.require2FA` is stored but
  not enforced). Per-user 2FA is fully enforced at login.
- 2FA enrolment is offered to every user; the policy of restricting it to OWNER/ADMIN is not
  enforced.
- The CI workflow has never run on GitHub from this environment; the service container and the
  actions are written from their documented behaviour.
- Email delivery receipts: invitations currently record `EMAIL_SENT` / `EMAIL_PROVIDER_NOT_CONFIGURED`
  but there is no bounce/complaint handling.
- Request-id propagation into the response of successful requests (currently errors only).
