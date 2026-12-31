# 09 — Security

## Requirement

Qattah protects credentials, JWTs, email tokens, and membership-scoped data.

## Version

Security requirements apply to the locked stack: NestJS `12.8.0` or a later `12.8.x` patch, NestJS JWT, Prisma ORM 7, PostgreSQL 19, and `@nestjs/throttler` `6.8.0` or a later `6.8.x` patch.

## Why these controls

These controls are required because:

1. The product stores accounts and shared money records.
2. Invitation and confirmation tokens grant account or membership changes.
3. An API without a frontend still needs server-side authorization on every request.

## Technical requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| TDR-SEC-01 | Secrets stay in environment variables. | Must |
| TDR-SEC-02 | Passwords are hashed with Argon2id before storage. | Must |
| TDR-SEC-03 | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/resend-verification`, `POST /api/auth/forgot-password`, and `POST /api/auth/reset-password` are rate-limited with `@nestjs/throttler` to 10 requests per 60 seconds per route per client IP, using the in-memory store. A request over that limit returns `429` and `RATE_LIMITED`. Invitation resend is not rate-limited. | Must |
| TDR-SEC-04 | Logs never contain passwords, raw tokens, token hashes, or the JWT secret. Required event logs may include the event name, ids, and email. | Must |
| TDR-SEC-05 | Input validation runs on the server for every write endpoint. | Must |
| TDR-SEC-06 | Every Qattah query checks membership on the server. | Must |
| TDR-SEC-07 | Protected API routes accept JWT only through `Authorization: Bearer <jwt>`. | Must |
| TDR-SEC-08 | Login, registration, resend-verification, and forgot-password responses do not leak extra account-existence detail beyond what the endpoint must return. | Must |

## Acceptance

This requirement is met when secrets are not committed, passwords and tokens are not stored or logged in raw form, and a non-member cannot read another Qattah.
