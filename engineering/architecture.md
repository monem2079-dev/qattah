# Qattah architecture

This document defines the application architecture for Qattah. It is a design document, not implementation.

Product behavior lives in [`PRDs/`](../PRDs/README.md). Stack and versions live in [`TDRs/`](../TDRs/README.md). This file defines how the API code is layered.

## 1. Architecture style

Qattah uses a three-layer architecture:

```text
Controller  ->  Service  ->  Repository
```

| Layer | Responsibility |
| --- | --- |
| Controller | Receives the HTTP request, verifies the JWT, validates input, calls a service, and returns the HTTP response. |
| Service | Owns business rules. Talks to repositories directly. |
| Repository | Talks to Prisma and PostgreSQL. Contains no business decisions. |

The call direction is one way:

```text
HTTP request
  -> Controller
    -> Service
      -> Repository
        -> Prisma
          -> PostgreSQL
```

## 2. Hard rules

1. A controller calls services. A controller does not call a repository.
2. A service calls repositories directly. A service does not call Prisma or PostgreSQL itself.
3. A service does not call another service.
4. A repository does not call a service or a controller.
5. A repository does not call another repository.
6. Business rules live in services. Controllers and repositories do not decide product behavior.
7. One controller action calls one service. That service may use more than one repository when the use case needs it.

These rules prevent service-to-service coupling. If two use cases need the same data, they share a repository, not a service call.

A Nest scheduled job may call `InvitationsService`. That job is not a controller and does not call a repository. `AuthService` still does not call `InvitationsService`.

## 3. Why this architecture

- Controllers stay thin and HTTP-specific.
- Services stay the only place for Qattah rules: invitations, splits, votes, and balances.
- Repositories isolate Prisma so a schema or query change does not leak into controllers.
- Forbidding service-to-service calls keeps each use case readable and avoids circular dependencies.
- Allowing a service to use several repositories keeps a multi-table transaction inside one service.

## 4. Layer details

### 4.1 Controller

In NestJS, a controller is a `@Controller()` class under `/api`.

A controller may:

- Read path params, query params, and JSON body
- Rely on the JWT guard for `Authorization: Bearer <jwt>`
- Validate request shape
- Call exactly one service method
- Map the service result or error to an HTTP response

A controller may not:

- Query Prisma
- Call a repository
- Calculate splits, balances, or vote results
- Send business emails itself
- Call another controller

Login issues a JWT through the NestJS auth module. A JWT guard protects controllers before they call a service. There is no `sessions` table.

### 4.2 Service

A service owns one use case or one domain area.

A service may:

- Enforce PRD rules
- Call one or more repositories directly
- Open a transaction through a repository or a unit-of-work helper that still ends in repositories
- Ask the mail module to send an email
- Return a domain result or a domain error

A service may not:

- Read HTTP request or response objects
- Call another service
- Import a controller
- Write SQL or Prisma queries inline

If expense approval needs membership data, `ExpenseService` reads `MembershipRepository`. It does not call `QattahService`.

### 4.3 Repository

A repository is the only layer that runs Prisma queries. The Nest Prisma module in `src/prisma/` may import Prisma Client to construct and reuse one client per process.

A repository may:

- Create, read, update, and delete records
- Run the Prisma queries for one aggregate or table group
- Participate in a transaction passed in by the service

A repository may not:

- Check product rules such as "only a full member can invite"
- Call a service
- Send email
- Know about HTTP status codes

## 5. Request flow

Example: create an expense.

```text
POST /api/qattahs/:qattahId/expenses
  -> ExpenseController
    -> JWT guard checks the token
    -> validates body
    -> ExpenseService.create(...)
      -> MembershipRepository.findActive(...)
      -> ExpenseRepository.createWithShares(...)
      -> ExpenseVoteRepository.create(...)
    -> returns 201 with the expense payload
```

Example: confirm email and attach pending invitations.

```text
POST /api/auth/verify-email
  -> AuthController
    -> AuthService.verifyEmail(...)
      -> UserRepository
      -> EmailTokenRepository
      -> InvitationRepository
      -> MembershipRepository
```

`AuthService` updates invitations through repositories. It does not call `InvitationService`. Email confirmation skips a still-pending invitation that is past `expires_at` and leaves expiry cleanup to `InvitationsService`.

Example: daily invitation expiry.

```text
Nest cron at 00:00 UTC
  -> invitation expiry job
    -> InvitationsService.expirePendingPastDue(...)
      -> InvitationRepository
      -> MembershipRepository
      -> ExpenseRepository
      -> ExpenseShareRepository
```

## 6. Module map

| Controller | Service | Repositories the service may use |
| --- | --- | --- |
| `AuthController` | `AuthService` | `UserRepository`, `EmailTokenRepository`, `InvitationRepository`, `MembershipRepository` |
| `QattahController` | `QattahService` | `QattahRepository`, `MembershipRepository`, `UserRepository`, `ExpenseRepository`, `ExpenseShareRepository` |
| `InvitationController` | `InvitationService` | `InvitationRepository`, `MembershipRepository`, `QattahRepository`, `UserRepository`, `ExpenseRepository`, `ExpenseShareRepository` |
| `ExpenseController` | `ExpenseService` | `ExpenseRepository`, `ExpenseShareRepository`, `ExpenseVoteRepository`, `MembershipRepository`, `QattahRepository`, `UserRepository` |

Controllers never skip the service layer. Services never skip the repository layer.

## 7. Cross-cutting pieces

These are not a fourth business layer. They support the three layers.

| Piece | Used by | Rule |
| --- | --- | --- |
| JWT guard | Controller | A NestJS guard verifies the JWT, then the controller passes the current user id to the service. |
| Rate limiter | Controller | `@nestjs/throttler` limits `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/resend-verification`, `POST /api/auth/forgot-password`, and `POST /api/auth/reset-password` to 10 requests per 60 seconds per route per client IP. A request over that limit returns `429` and `RATE_LIMITED`. The limiter is not a business layer and does not call a service or repository. |
| Application logs | Service | Services log the required PRD events. `MailService` logs email send failure. Logs may include the event name, ids, and email. Logs must not contain passwords, raw tokens, token hashes, or the JWT secret. |
| Mail module | Service | Only a service may send email, and only after the repository write succeeds. Controllers and repositories do not send email. A failed SMTP send is logged and is not retried by the API. |
| Scheduler | Invitation expiry job | `@nestjs/schedule` runs a daily Nest cron at 00:00 UTC. The job calls `InvitationsService`. It does not call a repository. |
| Error mapper | Controller | Domain errors become HTTP status codes and PRD error codes. Shared error, validation, and money conversion live in `src/common/`. |
| Prisma client | `src/prisma/` and repositories | `src/prisma/` constructs one Prisma Client per process and opens transactions. Only repositories run Prisma queries. Controllers and services do not import Prisma Client. |

## 8. Folder shape

The implementation should follow this shape:

```text
src/
  auth/
    auth.controller.ts
    auth.service.ts
    jwt.guard.ts
  qattahs/
    qattahs.controller.ts
    qattahs.service.ts
  invitations/
    invitations.controller.ts
    invitations.service.ts
    invitation-expiry.job.ts
  expenses/
    expenses.controller.ts
    expenses.service.ts
  common/
  repositories/
  prisma/
  mail/
```

NestJS controllers stay thin. A controller calls a service and does not call a repository.

## 9. Forbidden patterns

| Pattern | Why it is forbidden |
| --- | --- |
| Controller -> Repository | Skips business rules. |
| Service -> Service | Creates hidden coupling and circular flows. |
| Service -> Prisma | Breaks the repository boundary. |
| Repository -> Service | Reverses the architecture. |
| Controller -> Controller | HTTP handlers must stay independent. |
| Shared "god" service that every controller calls | Recreates service-to-service coupling under another name. |

## 10. Transaction rule

When a use case writes to more than one table, the service owns the transaction boundary and the repositories execute the writes.

Examples:

- Accept invitation: update invitation and membership together.
- Expire invitation: set invitation and membership to `expired`, delete that membership's pending-approval shares, and leave `responded_at` empty.
- Verify email: activate user, consume token, bind pending memberships.
- Approve expense: store the vote and, if complete, mark the expense approved.

Because services cannot call other services, every multi-step write stays inside one service and its repositories.

## 11. Acceptance

The architecture is accepted when:

1. Every API route enters through a controller.
2. Every controller action calls a service.
3. Every database access goes through a repository.
4. No service imports or calls another service.
5. No controller imports or calls a repository.
6. Split, invitation, vote, and balance rules live in services.
