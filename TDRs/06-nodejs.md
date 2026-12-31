# 06 — Node.js

## Requirement

The NestJS API runs on Node.js.

## Version

| Item | Value |
| --- | --- |
| Runtime | Node.js |
| Minimum required by NestJS 12.8.0 | `>= 20` |
| Project requirement | Node.js 22 LTS or newer |
| Checked local version on 31 December 2026 | `v26.15.1` |

Prisma ORM 7 does not require the higher Node.js floor of Prisma ORM 8. The project still uses Node.js 22 or newer so NestJS 12, Prisma 7, and current tooling stay on a supported runtime.

## Why Node.js

Node.js is required because:

1. NestJS runs on Node.js.
2. NestJS JWT, Prisma Client, and the PostgreSQL driver all run in the Node.js server runtime.
3. One runtime keeps local development, CI, and production aligned.

## Technical requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| TDR-NODE-01 | The project runs on Node.js 22 or newer. | Must |
| TDR-NODE-02 | The Node.js version satisfies the NestJS 12 engine requirement of `>= 20`. | Must |
| TDR-NODE-03 | Prisma Client and JWT verification run in the Node.js server runtime. | Must |
| TDR-NODE-04 | The repository documents the required Node.js version. | Must |

## Acceptance

This requirement is met when the API starts on Node.js 22 or newer.
