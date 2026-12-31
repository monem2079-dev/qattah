# 03 — Prisma ORM

## Requirement

Prisma ORM is the only application interface to PostgreSQL. Schema, queries, and migrations go through Prisma.

## Version

| Item | Value |
| --- | --- |
| CLI package | `prisma` |
| Client package | `@prisma/client` |
| Required version | `7.10.1` for both packages |
| Why this line | Prisma ORM 7 is the latest line that still provides `@prisma/client` |
| Support | Prisma ORM 7 receives fixes until 22 June 2028 |
| Not used now | Prisma ORM 8 (`prisma@8.0.2`, `@prisma/orm-postgres@8.0.1`) |

Prisma ORM 8 became generally available for PostgreSQL on 22 December 2026. Qattah keeps Prisma ORM `7.10.1` as the first implementation baseline. Authentication uses JWT, so the design does not depend on a database session adapter or a `sessions` table.

A later move to Prisma ORM 8 needs a TDR revision before implementation changes.

## Why Prisma

Prisma is the ORM because:

1. The Qattah data model is relational and maps cleanly to a Prisma schema.
2. Prisma migrations give a repeatable way to create and evolve the PostgreSQL schema.
3. Prisma Client gives typed queries in TypeScript, which reduces mismatch between the data model and the API.
4. Prisma stores users and domain data. JWT login does not need a Prisma session adapter.
5. Transactions in Prisma can wrap invitation acceptance, account binding, expense edits, and votes.
6. The team already chose Prisma, so the technical baseline follows that decision.

## Why not another data layer

| Alternative | Why it is not used |
| --- | --- |
| Raw SQL only | Possible, but the project chose an ORM, and Prisma already covers schema, typing, and migrations. |
| Drizzle or TypeORM | Capable ORMs, but they are not the chosen stack. |
| Prisma ORM 8 now | Current and PostgreSQL-ready, but the first baseline stays on Prisma ORM 7 until a TDR revision. |
| Prisma Postgres as a required host | Optional hosting choice. The requirement is Prisma ORM on PostgreSQL. |

## Technical requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| TDR-PRI-01 | The Prisma schema is the source of truth for the PostgreSQL data model. | Must |
| TDR-PRI-02 | Application reads and writes use Prisma Client `7.10.1`, or a later Prisma 7 patch. | Must |
| TDR-PRI-03 | The Prisma CLI is locked to the same Prisma 7 line as `@prisma/client`. | Must |
| TDR-PRI-04 | Prisma models cover users, email tokens, Qattahs, memberships, invitations, expenses, expense shares, and expense votes. There is no Prisma `Session` model and no refresh-token model. | Must |
| TDR-PRI-05 | Prisma enums are used for account status, email token type, membership role, membership status, invitation status, expense status, split type, and vote decision. | Must |
| TDR-PRI-06 | Local development and CI can generate Prisma Client and apply migrations against PostgreSQL. | Must |
| TDR-PRI-07 | Prisma Client is instantiated once per server process and reused. | Must |
| TDR-PRI-08 | Raw SQL is allowed only when Prisma cannot express a required query, and that exception is documented. | Must |
| TDR-PRI-09 | Prisma ORM 8 is not used in the first release unless a later TDR revision approves it. | Must |

## Acceptance

This requirement is met when the schema and migrations are Prisma-based, the application talks to PostgreSQL through Prisma Client 7, and login does not persist sessions in the database.
