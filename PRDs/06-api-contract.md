# 06 — API contract

This document is the client-facing contract. There is no UI in this project. Any consumer should be able to implement against these request and response shapes.

## 1. Conventions

- Base path: `/api`
- Content type: `application/json`
- Auth header for protected routes: `Authorization: Bearer <jwt>`
- Identifiers: UUID strings
- Timestamps: ISO-8601 UTC
- Dates: `YYYY-MM-DD`
- Money in requests and responses: decimal string with exactly two places, for example `"300.00"`. Request amounts are zero or greater. Response balances may be negative, for example `"-100.00"`.
- Currency in the first release: `EGP`

Success responses return the resource or a small result object. Failures return:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Amount must be greater than zero",
    "details": [
      { "field": "amount", "issue": "must_be_positive" }
    ]
  }
}
```

`details` is optional and used mainly for validation errors.

## 2. Common status codes

| Status | Use |
| --- | --- |
| 200 | Successful read or action |
| 201 | Resource created |
| 400 | Invalid input |
| 401 | Missing or invalid JWT |
| 403 | Authenticated but not allowed, or email not verified |
| 404 | Resource not found, or hidden because the caller is not a member |
| 409 | Conflict, such as duplicate invitation or already voted |
| 410 | Token expired |
| 429 | Rate limited |

A non-member reading a Qattah receives `404`, not `403`, so the API does not confirm that the Qattah exists.

`POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/resend-verification`, `POST /api/auth/forgot-password`, and `POST /api/auth/reset-password` allow 10 requests per 60 seconds per route per client IP. A request over that limit returns `429` and:

```json
{
  "error": {
    "code": "RATE_LIMITED",
    "message": "Too many requests"
  }
}
```

## 3. Auth payloads

### Register

`POST /api/auth/register`

Request:

```json
{
  "email": "ahmed@example.com",
  "password": "secret123",
  "passwordConfirmation": "secret123"
}
```

Response `201`:

```json
{
  "message": "Registration received. Check your email to confirm the account.",
  "email": "ahmed@example.com"
}
```

### Verify email

`POST /api/auth/verify-email`

```json
{
  "token": "raw-verification-token"
}
```

Response `200`:

```json
{
  "message": "Email confirmed",
  "email": "ahmed@example.com"
}
```

If this email had pending invitations that are not past `expiresAt`, they are accepted during this call. A still-pending invitation that is past `expiresAt` is skipped and left pending for later expiry.

### Resend verification

`POST /api/auth/resend-verification`

Request:

```json
{
  "email": "ahmed@example.com"
}
```

Response `200`:

```json
{
  "message": "If that email needs confirmation, a new verification email was sent."
}
```

The API returns this same `200` response when the email is unknown or the account is already active, and it does not send email in those cases. A successful resend stores a new verification token and marks earlier unused verification tokens used.

### Login

`POST /api/auth/login`

```json
{
  "email": "ahmed@example.com",
  "password": "secret123"
}
```

The API lowercases the email before comparison. Login requires a valid email and a non-empty password. It does not reuse the register password-strength rules.

If the email is unknown or the password is wrong, the API returns `401` and `INVALID_CREDENTIALS`. If the password matches and the account is still `pending_verification`, the API returns `403` and `EMAIL_NOT_VERIFIED`.

Response `200`:

```json
{
  "token": "jwt-token",
  "tokenType": "Bearer",
  "expiresIn": 604800,
  "user": {
    "id": "user-uuid",
    "email": "ahmed@example.com",
    "status": "active"
  }
}
```

The JWT expires after 7 days. It carries `sub` as the user id and `email`.

### Current user

`GET /api/auth/me`

Requires `Authorization: Bearer <jwt>`.

Response `200`:

```json
{
  "id": "user-uuid",
  "email": "ahmed@example.com",
  "status": "active"
}
```

The API reloads the user from the database by the JWT user id. A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`.

### Logout

`POST /api/auth/logout`

Requires `Authorization: Bearer <jwt>`.

No session row is stored. Logout succeeds when the client discards the JWT. The server writes nothing.

Response `200`:

```json
{
  "message": "Logged out"
}
```

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`.

### Forgot password

`POST /api/auth/forgot-password`

Request:

```json
{
  "email": "ahmed@example.com"
}
```

The API lowercases the email before comparison.

Response `200`:

```json
{
  "message": "If that email has an account, a password reset email was sent."
}
```

The API returns this same `200` response when the email is unknown or the account is still `pending_verification`, and it does not send email in those cases. A successful request stores a new `password_reset` token that expires in 1 hour and marks earlier unused password-reset tokens used. If the reset email fails after the new token is stored, the API still returns this `200`.

### Reset password

`POST /api/auth/reset-password`

```json
{
  "token": "raw-reset-token",
  "password": "secret123",
  "passwordConfirmation": "secret123"
}
```

The new password must be at least 8 characters and contain a letter and a number. `passwordConfirmation` must match `password`.

Response `200`:

```json
{
  "message": "Password updated"
}
```

The API does not return a JWT. The client logs in separately. Reset does not change account status. A `pending_verification` account stays unverified. JWTs issued before the reset stay valid until they expire.

An unknown or already used token returns `401` and `INVALID_TOKEN`. An expired token returns `410` and `TOKEN_EXPIRED`. A missing or invalid body returns `400` and `VALIDATION_ERROR`.

## 4. Qattah payloads

### Create

`POST /api/qattahs`

Requires `Authorization: Bearer <jwt>`.

```json
{
  "name": "Maadi apartment",
  "description": "Shared apartment costs"
}
```

The API trims `name`, then requires 2 to 80 characters. `description` is optional. A missing description is stored and returned as `null`. Currency is always `EGP` and is not accepted in the body.

Response `201`:

```json
{
  "id": "qattah-uuid",
  "name": "Maadi apartment",
  "description": "Shared apartment costs",
  "currency": "EGP",
  "ownerId": "user-uuid",
  "createdAt": "2026-12-31T09:00:00.000Z"
}
```

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. A missing or invalid body returns `400` and `VALIDATION_ERROR`.

### List

`GET /api/qattahs`

Requires `Authorization: Bearer <jwt>`.

The list includes only Qattahs where the caller has an `active` membership. `memberCount` counts `active` and `pending` memberships. `pendingExpenseCount` counts expenses on that Qattah with status `pending_approval`. `myBalance` is the caller's `active` membership balance on that Qattah, calculated from approved expenses only: paid minus shares. Money fields use the two-decimal money string. When the caller has no approved-expense balance yet, `myBalance` is `"0.00"`. A negative balance uses a leading minus, for example `"-100.00"`. When the Qattah has no pending expenses, `pendingExpenseCount` is `0`.

```json
{
  "items": [
    {
      "id": "qattah-uuid",
      "name": "Maadi apartment",
      "memberCount": 3,
      "myBalance": "-100.00",
      "pendingExpenseCount": 1
    }
  ]
}
```

A caller with no Qattahs receives `{ "items": [] }`.

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`.

### Detail

`GET /api/qattahs/:qattahId`

Requires `Authorization: Bearer <jwt>`.

`members` includes `active` and `pending` memberships. Pending invitations appear as pending members. The response has no separate pending-invitations array. Rejected and expired memberships are omitted. Each member `balance` is that membership's approved-expense paid amount minus shares. When a member has no approved-expense balance yet, `balance` is `"0.00"`. A negative balance uses a leading minus, for example `"-100.00"`. Rejected and expired memberships can still hold approved paid amounts or shares. Those amounts stay in the calculation so the sum of every membership balance on the Qattah equals zero, even though those memberships are omitted from detail.

```json
{
  "id": "qattah-uuid",
  "name": "Maadi apartment",
  "description": "Shared apartment costs",
  "currency": "EGP",
  "ownerId": "user-uuid",
  "members": [
    {
      "membershipId": "membership-uuid",
      "userId": "user-uuid",
      "email": "ahmed@example.com",
      "role": "owner",
      "status": "active",
      "balance": "200.00"
    },
    {
      "membershipId": "pending-membership-uuid",
      "userId": null,
      "email": "mona@example.com",
      "role": "member",
      "status": "pending",
      "balance": "-100.00"
    }
  ]
}
```

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. A `qattahId` that is not a UUID returns `400` and `VALIDATION_ERROR`. A missing Qattah, or a caller who is not an `active` member, returns `404` and `QATTAH_NOT_FOUND`.

## 5. Invitation payloads

### Create

`POST /api/qattahs/:qattahId/invitations`

Requires `Authorization: Bearer <jwt>`.

```json
{
  "email": "mona@example.com"
}
```

The API lowercases the email before comparison and storage. `kind` is `signup_required` when no completed account exists, including when the account is still `pending_verification`, and `existing_user` when the account is `active`. The invitation expires 14 days after creation. If the invitation email fails after the invitation is stored, the API still returns this `201`. If create finds a still-pending invitation for that email on the Qattah that is past `expiresAt`, the API expires that invitation and membership, then creates the new invitation.

Response `201`:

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

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. A missing or invalid body, or a `qattahId` that is not a UUID, returns `400` and `VALIDATION_ERROR`. A missing Qattah, or a caller who is not an `active` member, returns `404` and `QATTAH_NOT_FOUND`. Inviting the caller's own email returns `403` and `CANNOT_INVITE_SELF`. An email that is already a full member returns `409` and `ALREADY_MEMBER`. An email that already has a pending invitation on that Qattah that is not past `expiresAt` returns `409` and `INVITATION_ALREADY_PENDING`.

### Resend

`POST /api/qattahs/:qattahId/invitations/:invitationId/resend`

Requires `Authorization: Bearer <jwt>`. No body.

Any active member of that Qattah may resend a pending invitation. Resend stores a new invitation token hash and keeps the original `expiresAt`. A `signup_required` resend emails the new raw token. An `existing_user` resend emails the same invitation id. If the resend email fails after the new token hash is stored, the API still returns this `200`.

Response `200`:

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

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. A `qattahId` or `invitationId` that is not a UUID returns `400` and `VALIDATION_ERROR`. A missing Qattah, or a caller who is not an `active` member, returns `404` and `QATTAH_NOT_FOUND`. An unknown invitation, or an invitation that belongs to a different Qattah, returns `404` and `INVITATION_NOT_FOUND`. A pending invitation that is past `expiresAt` returns `400` and `INVITATION_EXPIRED` and stays pending. An invitation that is already accepted, rejected, or expired returns `400` and `INVITATION_NOT_PENDING`.

### Inspect token

`GET /api/invitations/token/:token`

This route is public. The API hashes the path token with SHA-256 hex and looks up `token_hash`. `kind` is `existing_user` when the related membership has a `user_id`, otherwise `signup_required`. `invitedByEmail` is always the inviter email. Inspect returns the current invitation status, including `accepted`, `rejected`, and `expired`. If inspect finds a still-`pending` invitation that is past `expiresAt`, it marks that invitation and membership `expired`, then returns `200` with status `expired`. Inspect does not join the user.

Response `200`:

```json
{
  "invitationId": "invitation-uuid",
  "qattahName": "Maadi apartment",
  "invitedByEmail": "ahmed@example.com",
  "email": "mona@example.com",
  "kind": "signup_required",
  "status": "pending",
  "expiresAt": "2027-01-14T09:00:00.000Z"
}
```

An unknown token returns `404` and `INVITATION_NOT_FOUND`.

### Incoming invitations

`GET /api/invitations`

Requires `Authorization: Bearer <jwt>`.

The list includes pending invitations whose membership `user_id` is the current user. If a matching invitation is still `pending` and past `expiresAt`, the API expires it first and omits it from the list. `invitedByEmail` is always the inviter email.

```json
{
  "items": [
    {
      "invitationId": "invitation-uuid",
      "qattahId": "qattah-uuid",
      "qattahName": "Maadi apartment",
      "invitedByEmail": "ahmed@example.com",
      "status": "pending",
      "expiresAt": "2027-01-14T09:00:00.000Z"
    }
  ]
}
```

A caller with no matching invitations receives `{ "items": [] }`.

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`.

### Accept

`POST /api/invitations/:invitationId/accept`

Requires `Authorization: Bearer <jwt>`. No body.

Only the invited account may accept: the current user id must equal the membership `user_id`. A signup invitation stays unbound until email confirmation. Accept sets the invitation to `accepted`, sets `responded_at`, sets the membership to `active`, and sets `joined_at`.

Response `200`:

```json
{
  "qattahId": "qattah-uuid"
}
```

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. An `invitationId` that is not a UUID returns `400` and `VALIDATION_ERROR`. An unknown invitation, or an invitation that is not visible to the caller, returns `404` and `INVITATION_NOT_FOUND`. A pending invitation that is past `expiresAt` is marked `expired`, then the API returns `400` and `INVITATION_EXPIRED`. An invitation that is already accepted, rejected, or expired returns `400` and `INVITATION_NOT_PENDING`.

### Reject

`POST /api/invitations/:invitationId/reject`

Requires `Authorization: Bearer <jwt>`. No body.

Only the invited account may reject: the current user id must equal the membership `user_id`. Reject sets the invitation and membership to `rejected`, sets `responded_at`, and deletes that membership's shares on expenses that are still `pending_approval`. Expense status and votes stay unchanged. The membership row stays in the table.

Response `200`:

```json
{
  "invitationId": "invitation-uuid",
  "status": "rejected"
}
```

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. An `invitationId` that is not a UUID returns `400` and `VALIDATION_ERROR`. An unknown invitation, or an invitation that is not visible to the caller, returns `404` and `INVITATION_NOT_FOUND`. A pending invitation that is past `expiresAt` is marked `expired`, then the API returns `400` and `INVITATION_EXPIRED`. An invitation that is already accepted, rejected, or expired returns `400` and `INVITATION_NOT_PENDING`.

## 6. Expense payloads

### Preview equal split

`POST /api/qattahs/:qattahId/expenses/preview`

Requires `Authorization: Bearer <jwt>`.

```json
{
  "amount": "100.00",
  "splitType": "equal"
}
```

Preview does not store an expense. The API converts `amount` to piasters, requires an amount greater than zero, and calculates equal-split shares across every current `active` and `pending` membership. Remainder piasters go one at a time to participants ordered by membership `created_at`, then `id`. `splitType` must be `equal`.

Response `200`:

```json
{
  "amount": "100.00",
  "shares": [
    { "membershipId": "ahmed-membership", "amount": "33.34" },
    { "membershipId": "sara-membership", "amount": "33.33" },
    { "membershipId": "mona-pending-membership", "amount": "33.33" }
  ]
}
```

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. A missing or invalid body, a `qattahId` that is not a UUID, `splitType` other than `equal`, or an amount that is not greater than zero, returns `400` and `VALIDATION_ERROR`. A missing Qattah, or a caller who is not an `active` member, returns `404` and `QATTAH_NOT_FOUND`.

### Create equal split

`POST /api/qattahs/:qattahId/expenses`

Requires `Authorization: Bearer <jwt>`.

```json
{
  "description": "Dinner",
  "amount": "300.00",
  "expenseDate": "2026-12-31",
  "splitType": "equal"
}
```

The API trims `description`, then requires 1 to 200 characters. `expenseDate` is `YYYY-MM-DD` and may be past, today, or future. `amount` must be greater than zero. An equal create omits `shares`. If `paidByMembershipId` is omitted, the API uses the caller's membership. The payer must be an `active` or `pending` membership on the same Qattah. Create stores a share for every current `active` and `pending` membership, including zeros, ordered by membership `created_at`, then `id`. Create uses current membership status and does not expire a past-due pending invitation. The expense starts as `pending_approval`, version 1, with the creator vote stored as `approved`. `automatic` is `true` when the vote membership belongs to the expense creator. If the creator is the only current `active` member, the API sets the expense to `approved` before returning.

Response `201`:

```json
{
  "id": "expense-uuid",
  "qattahId": "qattah-uuid",
  "description": "Dinner",
  "amount": "300.00",
  "currency": "EGP",
  "expenseDate": "2026-12-31",
  "splitType": "equal",
  "status": "pending_approval",
  "version": 1,
  "paidByMembershipId": "membership-uuid",
  "createdBy": "user-uuid",
  "shares": [
    { "membershipId": "ahmed-membership", "amount": "100.00" },
    { "membershipId": "sara-membership", "amount": "100.00" },
    { "membershipId": "mona-pending-membership", "amount": "100.00" }
  ],
  "votes": [
    {
      "membershipId": "ahmed-membership",
      "decision": "approved",
      "automatic": true
    }
  ]
}
```

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. A missing or invalid body, a `qattahId` that is not a UUID, an equal create that includes `shares`, a manual create that omits `shares`, `splitType` other than `equal` or `manual`, an amount that is not greater than zero, a negative or invalid share, every share equal to zero, or an unknown, off-Qattah, or duplicate share membership, returns `400` and `VALIDATION_ERROR`. If manual shares do not sum to `amount`, the API returns `400` and `SPLIT_SUM_MISMATCH`. A payer membership that is unknown, on another Qattah, or `rejected` or `expired` on this Qattah returns `409` and `INVALID_PAYER`. A missing Qattah, or a caller who is not an `active` member, returns `404` and `QATTAH_NOT_FOUND`.

### Create manual split

```json
{
  "description": "Dinner",
  "amount": "90.00",
  "expenseDate": "2026-12-31",
  "paidByMembershipId": "mona-membership",
  "splitType": "manual",
  "shares": [
    { "membershipId": "mona-membership", "amount": "40.00" },
    { "membershipId": "ahmed-membership", "amount": "30.00" },
    { "membershipId": "sara-membership", "amount": "20.00" }
  ]
}
```

A manual create requires `shares`. A membership omitted from `shares` gets a zero share. The same create success body and error codes as equal create apply. If the shares do not sum to `amount`, the API returns `400` and `SPLIT_SUM_MISMATCH`.

### List Qattah expenses

`GET /api/qattahs/:qattahId/expenses`

Requires `Authorization: Bearer <jwt>`.

The list includes pending, approved, and rejected expenses on that Qattah. Items are ordered by `expenseDate` descending, then `createdAt` descending. The list body omits shares and votes.

Response `200`:

```json
{
  "items": [
    {
      "id": "expense-uuid",
      "description": "Dinner",
      "amount": "300.00",
      "currency": "EGP",
      "expenseDate": "2026-12-31",
      "splitType": "equal",
      "status": "pending_approval",
      "version": 1,
      "paidByMembershipId": "membership-uuid",
      "createdBy": "user-uuid"
    }
  ]
}
```

A Qattah with no expenses receives `{ "items": [] }`.

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. A `qattahId` that is not a UUID returns `400` and `VALIDATION_ERROR`. A missing Qattah, or a caller who is not an `active` member, returns `404` and `QATTAH_NOT_FOUND`.

### Read expense

`GET /api/expenses/:expenseId`

Requires `Authorization: Bearer <jwt>`.

Response `200` uses the same body as create `201`, including shares and current-version votes. `automatic` is `true` when the vote membership belongs to the expense creator.

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. An `expenseId` that is not a UUID returns `400` and `VALIDATION_ERROR`. A missing expense, or a caller who is not an `active` member of that expense's Qattah, returns `404` and `EXPENSE_NOT_FOUND`.

### Edit expense

`PATCH /api/expenses/:expenseId`

Requires `Authorization: Bearer <jwt>`.

The body is the same full body as create: `description`, `amount`, `expenseDate`, `splitType`, optional `paidByMembershipId`, and `shares` on a manual split. The same trim, date, amount, split-type, equal-omit-shares, and manual-require-shares rules as create apply. Only the expense creator may edit, and only while status is `pending_approval` or `rejected`. Edit uses current `active` and `pending` memberships and does not expire a past-due pending invitation. If `paidByMembershipId` is omitted, the API keeps the current payer. The payer must still be an `active` or `pending` membership on the same Qattah. Edit deletes every current share on that expense, then stores a share for every current `active` and `pending` membership, including zeros. The version increments, status returns to `pending_approval`, old votes stay stored and no longer count, and a new creator vote is stored as `approved` on the new version. If the creator is the only current `active` member, the API sets the expense to `approved` before returning.

Response `200` uses the same body as create `201`, including status, version, shares, and current-version votes. `automatic` is `true` when the vote membership belongs to the expense creator.

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. A missing or invalid body, an `expenseId` that is not a UUID, an equal edit that includes `shares`, a manual edit that omits `shares`, `splitType` other than `equal` or `manual`, an amount that is not greater than zero, a negative or invalid share, every share equal to zero, or an unknown, off-Qattah, or duplicate share membership, returns `400` and `VALIDATION_ERROR`. If manual shares do not sum to `amount`, the API returns `400` and `SPLIT_SUM_MISMATCH`. A payer membership that is unknown, on another Qattah, or `rejected` or `expired` on this Qattah returns `409` and `INVALID_PAYER`. A missing expense, a caller who is not an `active` member of that expense's Qattah, or a pending invitee, returns `404` and `EXPENSE_NOT_FOUND`. An approved expense, or an active member who is not the creator, returns `409` and `EXPENSE_NOT_EDITABLE`.

### Vote

`POST /api/expenses/:expenseId/approve`

`POST /api/expenses/:expenseId/reject`

Requires `Authorization: Bearer <jwt>`. No body.

Only an `active` member of the expense Qattah may vote. A pending invitee cannot vote. The vote is stored on the current expense version. The creator already has an automatic approved vote on create. A reject sets the expense to `rejected`. When every current `active` member has an `approved` vote on the current version and no current-version vote is `rejected`, the API sets the expense to `approved`. Join does not write a vote. A later vote recounts current `active` members, so a newly joined member blocks approval until they vote. Invitation reject or expiry leaves expense status unchanged.

Response `200` uses the same body as create `201`, including status, shares, and current-version votes. `automatic` is `true` when the vote membership belongs to the expense creator.

A missing, invalid, or expired JWT returns `401` and `UNAUTHORIZED`. If the user is missing or not `active`, the API also returns `401` and `UNAUTHORIZED`. An `expenseId` that is not a UUID returns `400` and `VALIDATION_ERROR`. A missing expense, a caller who is not an `active` member of that expense's Qattah, or a pending invitee, returns `404` and `EXPENSE_NOT_FOUND`. A vote on an expense that is already `approved` or `rejected` returns `400` and `EXPENSE_NOT_PENDING`. A second vote by the same member on the current version, including a later creator vote, returns `409` and `ALREADY_VOTED`.

## 7. Error codes

| Code | Status | Meaning |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | Request body or params failed validation |
| `EMAIL_ALREADY_REGISTERED` | 409 | Registration email is already used |
| `EMAIL_NOT_VERIFIED` | 403 | Login attempted before confirmation |
| `INVALID_CREDENTIALS` | 401 | Login email or password is wrong |
| `INVALID_TOKEN` | 401 | Token is missing, unknown, or already used |
| `TOKEN_EXPIRED` | 410 | Token lifetime ended |
| `UNAUTHORIZED` | 401 | Access token missing or invalid |
| `FORBIDDEN` | 403 | Caller is authenticated but cannot perform the action |
| `QATTAH_NOT_FOUND` | 404 | Qattah does not exist or caller is not a full member |
| `INVITATION_NOT_FOUND` | 404 | Invitation does not exist or is not visible to the caller |
| `INVITATION_ALREADY_PENDING` | 409 | Email already has a pending invitation on this Qattah |
| `ALREADY_MEMBER` | 409 | Email is already a full member |
| `CANNOT_INVITE_SELF` | 403 | Caller invited their own email |
| `INVITATION_EXPIRED` | 400 | Invitation lifetime ended |
| `INVITATION_NOT_PENDING` | 400 | Invitation was already accepted, rejected, or expired |
| `EXPENSE_NOT_FOUND` | 404 | Expense does not exist or caller cannot see it |
| `EXPENSE_NOT_EDITABLE` | 409 | Expense is approved, or caller is not the creator |
| `EXPENSE_NOT_PENDING` | 400 | Vote attempted on an expense that is no longer pending |
| `ALREADY_VOTED` | 409 | Member already voted on the current expense version |
| `SPLIT_SUM_MISMATCH` | 400 | Manual shares do not sum to the expense amount |
| `INVALID_PAYER` | 409 | Payer membership is not on this Qattah |
| `RATE_LIMITED` | 429 | Too many requests |

## 8. Email token usage

The API emails contain raw tokens. A client uses them as follows:

| Email | Client action |
| --- | --- |
| Registration confirmation | `POST /api/auth/verify-email` with `token` |
| Invitation for a new user | `GET /api/invitations/token/:token`, then register with the invited email |
| Invitation for an existing user | Log in, then accept or reject by invitation id |
| Password reset | `POST /api/auth/reset-password` with `token`, `password`, and `passwordConfirmation` |

The first release does not host pages for these links. Token handling is an API concern.
