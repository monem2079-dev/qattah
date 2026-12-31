# Qattah — Technical Design Requirements (TDRs)

This folder holds the technical requirements for Qattah. It does not contain application code.

Product behavior lives in [`PRDs/`](../PRDs/README.md). These TDRs define how that product must be built, which versions to use, and why each technology was chosen.

## Document index

| File | Requirement |
| --- | --- |
| [01-nestjs.md](./01-nestjs.md) | NestJS as the API framework |
| [02-postgresql.md](./02-postgresql.md) | PostgreSQL as the database |
| [03-prisma.md](./03-prisma.md) | Prisma ORM for schema, queries, and migrations |
| [04-jwt-auth.md](./04-jwt-auth.md) | NestJS JWT authentication |
| [05-typescript.md](./05-typescript.md) | TypeScript as the application language |
| [06-nodejs.md](./06-nodejs.md) | Node.js runtime |
| [07-api.md](./07-api.md) | HTTP API rules |
| [08-email.md](./08-email.md) | Transactional email |
| [09-security.md](./09-security.md) | Security requirements |
| [10-local-development.md](./10-local-development.md) | Local setup requirements |

## Locked stack and versions

Versions below were checked on 31 December 2026. At implementation time, use these lines unless a newer patch on the same line is available.

| Area | Choice | Required version |
| --- | --- | --- |
| Framework | NestJS | `12.8.0`, or a later `12.8.x` patch |
| Scheduler | NestJS schedule | `@nestjs/schedule@12.0.5`, or a later `12.0.x` patch |
| Rate limiting | NestJS throttler | `@nestjs/throttler@6.8.0`, or a later `6.8.x` patch |
| Database | PostgreSQL | `19.x`, current minor `19.0` |
| ORM | Prisma ORM | `7.10.1` for `prisma` and `@prisma/client` |
| Authentication | NestJS JWT | `@nestjs/jwt@12.0.6`, `@nestjs/passport@12.0.3`, `passport-jwt@4.0.1` |
| Language | TypeScript | Typecheck `7.1.2`; Nest CLI uses TypeScript 6 beside it |
| Runtime | Node.js | `>= 20`, required by NestJS 12 |
| Email | SMTP | First implementation provider |

The application architecture is Controller -> Service -> Repository. Authentication uses JWT. Login does not write to a `sessions` table. Prisma ORM stays on `7.10.1` for this first design baseline. Details are in [01-nestjs.md](./01-nestjs.md), [03-prisma.md](./03-prisma.md), and [04-jwt-auth.md](./04-jwt-auth.md).

## Scope of this folder

These documents are requirements only. Implementation starts later, after the TDRs are accepted.
