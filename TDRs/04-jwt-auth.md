# 04 — JWT authentication

## Requirement

Authentication is implemented in NestJS with JWT. Users sign in with email and password. Successful login returns a JWT. Protected API routes require that JWT. There is no `sessions` table.

NextAuth is not used. NextAuth belongs to the previous Next.js direction. The project is now NestJS and API-only.

## Version

| Item | Value |
| --- | --- |
| JWT module | `@nestjs/jwt` `12.0.6` |
| Passport integration | `@nestjs/passport` `12.0.3` |
| JWT strategy | `passport-jwt` `4.0.1` |
| Token transport | `Authorization: Bearer <jwt>` |
| Token lifetime | 7 days |
| Database session store | Not used |

## Why NestJS JWT

NestJS JWT is the authentication approach because:

1. The project is a NestJS API, so auth should use NestJS modules and guards.
2. JWT fits an API-only first release. Clients send `Authorization: Bearer <jwt>` on every request.
3. The API stays stateless. Login does not create a row in a `sessions` table.
4. The JWT can carry the current user id and email for authorization checks.
5. Logout does not need a server-side session delete. The client discards the token, and the token expires after 7 days.

## Why not another auth approach

| Alternative | Why it is not used |
| --- | --- |
| NextAuth | NextAuth is tied to the previous Next.js choice. The framework is now NestJS. |
| Database sessions | Requires a `sessions` table. The current decision is JWT, with no session table. |
| Server-side session cookies only | Fits a browser app more than an API-only first release. |
| Hosted auth vendors | Adds an external identity product that the current requirements do not need. |

## Technical requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| TDR-AUTH-01 | Login is handled by the NestJS auth module with email and password. | Must |
| TDR-AUTH-02 | The project uses `@nestjs/jwt`, `@nestjs/passport`, and `passport-jwt` on the versions listed above, or later compatible patches. | Must |
| TDR-AUTH-03 | Login does not persist sessions in PostgreSQL. | Must |
| TDR-AUTH-04 | Successful login returns a JWT that expires after 7 days. | Must |
| TDR-AUTH-05 | Protected API routes require `Authorization: Bearer <jwt>`. Missing, invalid, or expired tokens return unauthorized. | Must |
| TDR-AUTH-06 | An account with status `pending_verification` cannot receive a JWT. | Must |
| TDR-AUTH-07 | After email confirmation, the account becomes `active` and can sign in. | Must |
| TDR-AUTH-08 | Failed login returns a generic invalid-credentials result. | Must |
| TDR-AUTH-09 | The JWT identifies the current user with `sub` as the user id and `email` for authorization checks. | Must |
| TDR-AUTH-10 | Registration, email confirmation, invitation tokens, password reset, login, and JWT verification are NestJS auth endpoints and guards. | Must |
| TDR-AUTH-11 | The JWT secret is read from the `JWT_SECRET` environment variable, required at NestJS startup, and never committed to the repository. | Must |
| TDR-AUTH-12 | Passwords are hashed with Argon2id before storage. Plain-text passwords are never written to PostgreSQL, logs, or emails. | Must |
| TDR-AUTH-13 | The database has no `sessions` table. | Must |

## Acceptance

This requirement is met when a verified user can sign in and receive a JWT, an unverified user cannot, protected API routes reject a missing or invalid JWT, and PostgreSQL has no `sessions` table.
