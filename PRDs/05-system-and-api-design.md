# 05 — System and API design

## 1. Architecture

Qattah is an API-only backend in the first release:

```text
API client
  -> Qattah HTTP API
    -> database
    -> email service
```

| Layer | Choice | Reason |
| --- | --- | --- |
| API | REST JSON over HTTP | One contract for any future client |
| Runtime | Node.js | Fits a small API service |
| Framework | NestJS | API-only backend with Controller -> Service -> Repository |
| Database | PostgreSQL | Clear relations between user, Qattah, invitation, and expense |
| Data access | Prisma | Model close to the entities in the data document |
| Auth | NestJS JWT | API login returns a JWT. No sessions table |
| Email | SMTP | Registration confirmation, invitations, password reset |
| Hosting | Any platform that runs Node.js and PostgreSQL | The first release does not need a complex topology |

No frontend application is part of this repository. Emails carry tokens. A client submits those tokens back to the API.

## 2. System boundary

The API is the source of truth for:

- Email confirmation before login
- Membership checks before Qattah reads and writes
- Split totals
- Vote completion
- Membership binding after registration
- Balance calculation

A client may preview values. Persistence, authorization, and final calculation happen on the server.

## 3. HTTP API

All routes live under `/api`. Responses are JSON. Errors use one shape:

```json
{
  "error": {
    "code": "INVITATION_EXPIRED",
    "message": "This invitation has expired"
  }
}
```

Protected routes require:

```http
Authorization: Bearer <jwt>
```

### Account

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register` | Register with email and password |
| POST | `/api/auth/verify-email` | Confirm email with token |
| POST | `/api/auth/resend-verification` | Resend confirmation email |
| POST | `/api/auth/login` | Log in and receive a JWT |
| POST | `/api/auth/logout` | Client-side logout acknowledgement. No session row is deleted |
| GET | `/api/auth/me` | Current user |
| POST | `/api/auth/forgot-password` | Request password reset |
| POST | `/api/auth/reset-password` | Set a new password |

`POST /api/auth/register`

```json
{
  "email": "ahmed@example.com",
  "password": "secret123",
  "passwordConfirmation": "secret123"
}
```

Success: `201` with a message that a confirmation email was sent. The account does not receive tokens before confirmation and login.

`POST /api/auth/login`

```json
{
  "email": "ahmed@example.com",
  "password": "secret123"
}
```

Success returns a JWT and the user. If the password matches and the account is unverified: `403` and `EMAIL_NOT_VERIFIED`. If the email is unknown or the password is wrong: `401` and `INVALID_CREDENTIALS`.

`GET /api/auth/me` requires a valid JWT and returns the current user.

`POST /api/auth/logout` requires a valid JWT and returns `200`. The server stores no session.

`POST /api/auth/forgot-password` accepts an email and always returns the same generic `200`. It sends a reset email only for an `active` account.

`POST /api/auth/reset-password` accepts the reset token, the new password, and password confirmation. Success returns `200` and does not return a JWT.

### Qattah

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/qattahs` | Current user's Qattahs |
| POST | `/api/qattahs` | Create a Qattah |
| GET | `/api/qattahs/:qattahId` | Qattah detail, members, and balances |
| GET | `/api/qattahs/:qattahId/expenses` | Qattah expenses |

`POST /api/qattahs`

```json
{
  "name": "Maadi apartment",
  "description": "Shared apartment costs"
}
```

### Invitations

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/qattahs/:qattahId/invitations` | Invite by email |
| POST | `/api/qattahs/:qattahId/invitations/:invitationId/resend` | Resend invitation email |
| GET | `/api/invitations` | Pending invitations for the current user |
| POST | `/api/invitations/:invitationId/accept` | Existing user accepts |
| POST | `/api/invitations/:invitationId/reject` | Existing user rejects |
| GET | `/api/invitations/token/:token` | Inspect an invitation token from email |

`POST /api/qattahs/:qattahId/invitations`

```json
{
  "email": "mona@example.com"
}
```

The API lowercases the email. Success is `201`:

```json
{
  "invitationId": "invitation-uuid",
  "qattahId": "qattah-uuid",
  "email": "mona@example.com",
  "kind": "signup_required",
  "status": "pending",
  "expiresAt": "2027-01-14T09:00:00.000Z"
}
```

`kind` is `signup_required` when no completed account exists, including when the account is still `pending_verification`, and `existing_user` when the account exists and is confirmed.

`POST /api/qattahs/:qattahId/invitations/:invitationId/resend` takes no body. Any active member of that Qattah may resend a pending invitation. Success is `200` with the same invitation fields as create.

Invitation token inspection is public. The API hashes the path token and returns Qattah name, inviter email, invited email, kind, status, and expiry. If inspect finds a still-pending invitation that is past `expiresAt`, it marks that invitation and membership expired, then returns the current status. Inspect does not join the user.

- If no completed account exists, `kind` is `signup_required`, and the response includes the invited email.
- If the membership is bound to a user, `kind` is `existing_user`. The invited user logs in and accepts or rejects by invitation id.

`GET /api/invitations` returns pending invitations bound to the current user. If a listed invitation is still pending and past `expiresAt`, the API expires it first and omits it from the list.

### Expenses

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/qattahs/:qattahId/expenses/preview` | Preview an equal split |
| POST | `/api/qattahs/:qattahId/expenses` | Create an expense |
| GET | `/api/qattahs/:qattahId/expenses` | List Qattah expenses |
| GET | `/api/expenses/:expenseId` | Expense detail, shares, and votes |
| PATCH | `/api/expenses/:expenseId` | Edit a pending or rejected expense |
| POST | `/api/expenses/:expenseId/approve` | Accept the expense |
| POST | `/api/expenses/:expenseId/reject` | Reject the expense |

Manual split:

```json
{
  "description": "Dinner",
  "amount": "300.00",
  "expenseDate": "2026-12-31",
  "paidByMembershipId": "....",
  "splitType": "manual",
  "shares": [
    { "membershipId": "....", "amount": "100.00" },
    { "membershipId": "....", "amount": "100.00" },
    { "membershipId": "....", "amount": "100.00" }
  ]
}
```

Equal split:

```json
{
  "description": "Dinner",
  "amount": "300.00",
  "expenseDate": "2026-12-31",
  "paidByMembershipId": "....",
  "splitType": "equal"
}
```

The server calculates equal-split shares. An equal create omits `shares`. A manual create includes a `shares` array. Amounts in the API are sent as decimal strings with two places. The server converts them to piasters. Create stores a share for every current `active` and `pending` membership, including zeros. If the creator is the only current full member, create stores the expense as `approved`.

## 4. Authorization

| Action | Condition |
| --- | --- |
| Read current user | Valid JWT and an `active` user |
| Log out | Valid JWT |
| Create a Qattah | Valid JWT and an `active` user |
| Read a Qattah | Valid JWT, an `active` user, and an `active` membership on the Qattah |
| Invite a member | Valid JWT, an `active` user, and an `active` membership on the Qattah |
| Resend an invitation | Valid JWT, an `active` user, and an `active` membership on the Qattah |
| Accept or reject an invitation | Valid JWT, an `active` user, and the invited account only |
| Preview an equal split | Valid JWT, an `active` user, and an `active` membership on the Qattah |
| Add an expense | Valid JWT, an `active` user, and an `active` membership on the Qattah |
| List Qattah expenses | Valid JWT, an `active` user, and an `active` membership on the Qattah |
| Read an expense | Valid JWT, an `active` user, and an `active` membership on the expense Qattah |
| Edit an expense | Valid JWT, an `active` user, an `active` membership on the expense Qattah, the expense creator, and status is `pending_approval` or `rejected` |
| Vote on an expense | Valid JWT, an `active` user, and an `active` membership on the same Qattah |
| List my invitations | Valid JWT, an `active` user, and pending invitations bound to that user |
| Inspect an invitation token | Public. A known token returns the current invitation status |

## 5. Email

| Email | When it is sent | Core content |
| --- | --- | --- |
| Registration confirmation | After account creation and after resend | Verification token, valid 24 hours |
| Registration invitation | Invite to an email with no completed account | Qattah name, inviter name or email, invitation token |
| Join invitation | Invite to an existing account | Qattah name, inviter name or email, invitation id |
| Password reset | User request | Reset token, valid 1 hour |

Because this project has no frontend, emails include the raw token and the API path that consumes it. A later client can wrap those tokens in its own links. The database stores only the SHA-256 hex hash of the raw token.

## 6. Security

- Passwords are hashed with Argon2id.
- Login returns a JWT. The JWT is not stored in PostgreSQL. There is no `sessions` table.
- Email and invitation tokens expire and close after use.
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/resend-verification`, `POST /api/auth/forgot-password`, and `POST /api/auth/reset-password` are rate-limited to 10 requests per 60 seconds per route per client IP. A request over that limit returns `429` and `RATE_LIMITED`. Invitation resend is not rate-limited.
- Every Qattah query checks membership on the server.
- Login, registration, resend-verification, and forgot-password responses do not leak extra detail that helps guess accounts.
- Input is validated on the server: email, amounts, identifiers, and entity state before any change.

## 7. Background work

- Mark a still-pending invitation `expired` when it is inspected, listed, accepted, or rejected after `expiresAt`.
- When create finds a still-pending invitation that is past `expiresAt`, expire that invitation and membership, then create the new invitation.
- Resend of a still-pending invitation that is past `expiresAt` returns `INVITATION_EXPIRED` and does not write `expired`.
- Email confirmation skips a still-pending invitation that is past `expiresAt` and leaves those rows pending for later expiry.
- Run a daily Nest cron at 00:00 UTC that expires leftover still-pending invitations past `expiresAt`.
- If the email provider fails, log the failure without the raw token. The client retries confirmation with resend-verification, invitation email with invitation resend, and password-reset email with forgot-password. The API does not retry a failed SMTP send.

In the first release, expiry writes on inspect, list, accept, reject, and create, plus the daily cleanup job, close leftover pending invitations.

## 8. Logging

At minimum, log:

- New account registration
- Confirmation success
- Confirmation failure from `POST /api/auth/verify-email` when the result is `INVALID_TOKEN` or `TOKEN_EXPIRED`
- Qattah creation
- Invitation create, accept, reject, and expire
- Expense create, edit, approve, and reject
- Email send failure

Invitation expire is logged for every expire write: inspect, list, accept, reject, create, and the daily cleanup job.

Each of those logs may include the event name, ids, and email. Logs must not contain passwords, raw tokens, token hashes, or the JWT secret.
