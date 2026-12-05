# ARCTERYX | NEXT-GEN HOST — API Contract

Single source of truth for the customer authentication, catalog, ordering, and provisioning endpoints. The real billing backend (Fastify + PostgreSQL + Pterodactyl) will match this contract; `lib/mockApi.js` implements it in-memory when `MOCK_API=true`.

## Conventions
- Session authentication uses an `HttpOnly`, `SameSite=Strict` cookie (`arcteryx_sid`). Browser clients must send `credentials: "include"`.
- Never store tokens, passwords, or user objects in `localStorage` or `sessionStorage`.
- All error responses use HTTP 4xx/5xx with the JSON shape:
  ```json
  { "error": { "code": "ERROR_CODE", "message": "Human-readable explanation." } }
  ```
- Required error codes:
  `VALIDATION`, `UNAUTHENTICATED`, `EMAIL_TAKEN`, `INVALID_CREDENTIALS`, `EMAIL_NOT_VERIFIED`, `TOKEN_INVALID`, `OUT_OF_CAPACITY`, `PLAN_UNAVAILABLE`, `RATE_LIMITED`.

---

## Auth Endpoints

### `POST /api/auth/register`
- **Request**: `{ "name": string, "email": string, "password": string }` (password >= 10 characters)
- **201 Success**: `{ "ok": true, "message": "Account created. Check your email to verify your address.", "demoVerificationUrl"?: string }` (`demoVerificationUrl` is only present when `MOCK_API=true`)
- **Errors**: `VALIDATION` (400), `EMAIL_TAKEN` (409), `RATE_LIMITED` (429)

### `POST /api/auth/verify-email`
- **Request**: `{ "token": string }`
- **200 Success**: `{ "ok": true, "message": "Email verified. You can now log in." }`
- **Errors**: `VALIDATION` (400), `TOKEN_INVALID` (400)

### `POST /api/auth/resend-verification`
- **Rate limits**: enforced per IP and per normalized email address (`RATE_LIMITED` 429 with `Retry-After` header and `error.retryAfterSeconds`).
- **Request**: `{ "email": string }`
- **200 Success**: `{ "ok": true, "message": "If an unverified account exists for that email, a new verification link has been sent." }` (always returns the exact same response whether the email exists, does not exist, or is already verified)
- **Errors**: `VALIDATION` (400), `RATE_LIMITED` (429)

### `POST /api/auth/login`
- **Request**: `{ "email": string, "password": string }`
- **200 Success**: `{ "ok": true, "user": { "id": string, "name": string, "email": string } }` (sets `arcteryx_sid` cookie)
- **Errors**: `VALIDATION` (400), `INVALID_CREDENTIALS` (401 — same generic message whether email exists or password is wrong), `EMAIL_NOT_VERIFIED` (403), `RATE_LIMITED` (429)

### `POST /api/auth/logout`
- **Request**: empty body
- **200 Success**: `{ "ok": true }` (clears `arcteryx_sid` cookie)

### `GET /api/auth/me`
- **200 Success**: `{ "user": { "id": string, "name": string, "email": string } }`
- **Errors**: `UNAUTHENTICATED` (401)

### `POST /api/auth/forgot`
- **Request**: `{ "email": string }`
- **200 Success**: `{ "ok": true, "message": "If an account with that email exists, a password reset link has been sent." }` (identical response whether or not the email exists)
- **Errors**: `VALIDATION` (400), `RATE_LIMITED` (429)

### `POST /api/auth/reset`
- **Request**: `{ "token": string, "password": string }` (password >= 10 characters)
- **200 Success**: `{ "ok": true, "message": "Password updated. You can now log in." }`
- **Errors**: `VALIDATION` (400), `TOKEN_INVALID` (400)

### `POST /api/auth/change-password`
- **Auth**: required (`arcteryx_sid`)
- **Request**: `{ "currentPassword": string, "newPassword": string }` (newPassword >= 10 characters)
- **200 Success**: `{ "ok": true, "message": "Password updated." }`
- **Errors**: `UNAUTHENTICATED` (401), `VALIDATION` (400), `INVALID_CREDENTIALS` (401)

---

## Catalog, Orders & Provisioning Endpoints

### `GET /api/catalog`
- **200 Success**: `{ "plans": [...], "addons": [...], "software": [...], "locations": [...] }`
  - `plans` items include `enabled`, `billingPeriods`, `supports: { plugins, mods }`, `prices: { NPR, INR }`.

### `POST /api/orders`
- **Auth**: required (`arcteryx_sid`)
- **Headers**: `Idempotency-Key: <uuid>` (required)
- **Request**:
  ```json
  {
    "planId": "iron",
    "billingPeriod": "monthly",
    "addons": [{ "id": "addon-ram-1gb", "quantity": 1 }],
    "softwareId": "paper",
    "version": "Latest stable",
    "serverName": "my-survival-smp",
    "locationId": "india-1",
    "currency": "NPR"
  }
  ```
- **201 Success** (200 on idempotent replay):
  ```json
  {
    "order": {
      "id": "ORD-...",
      "serverId": "SRV-...",
      "planId": "iron",
      "billingPeriod": "monthly",
      "currency": "NPR",
      "estimatedTotal": 1519,
      "status": "PENDING_PAYMENT",
      "createdAt": "2026-12-04T00:00:00.000Z"
    }
  }
  ```
- **Errors**: `UNAUTHENTICATED` (401), `VALIDATION` (400), `PLAN_UNAVAILABLE` (400), `OUT_OF_CAPACITY` (409)

### `GET /api/orders/:id`
- **Auth**: required (`arcteryx_sid`, owner of the order)
- **200 Success**: `{ "order": { ... } }`
- **Errors**: `UNAUTHENTICATED` (401), `VALIDATION` (404/400)

### `GET /api/servers/:id/status`
- **Auth**: required (`arcteryx_sid`, owner of the server)
- **200 Success**:
  ```json
  {
    "id": "SRV-...",
    "orderId": "ORD-...",
    "serverName": "my-survival-smp",
    "state": "PENDING_PAYMENT | PROVISIONING | ACTIVE | PROVISIONING_FAILED | NEEDS_REVIEW | PAST_DUE | SUSPENDED | EXPIRED | TERMINATED",
    "address": "my-survival-smp.in.example:25565",
    "panelUrl": "[TODO]",
    "updatedAt": "2026-12-04T00:00:00.000Z"
  }
  ```
- **Errors**: `UNAUTHENTICATED` (401), `VALIDATION` (404)
