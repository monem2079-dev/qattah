# 02 — PostgreSQL

## Requirement

PostgreSQL is the system of record for Qattah. All persistent application data lives in PostgreSQL.

## Version

| Item | Value |
| --- | --- |
| Database | PostgreSQL |
| Required major version | `19` |
| Current minor on 31 December 2026 | `19.0`, released 19 November 2026 |
| Support window | Until 19 November 2031 |
| Allowed fallback | PostgreSQL `18.7` only if the chosen host does not yet offer 19 |
| Not allowed | PostgreSQL 14 or older, which is already end-of-life |

PostgreSQL 19 is the current stable major release. The project should run the latest minor of the chosen major version.

## Why PostgreSQL

PostgreSQL is the database because:

1. Qattah data is relational: users, Qattahs, memberships, invitations, expenses, shares, and votes all reference each other.
2. Money movement needs transactions. Invitation acceptance, email confirmation binding, expense edits, and votes must commit or roll back together.
3. Unique constraints and foreign keys can enforce one account per email, and one active or pending membership per email on a Qattah.
4. UUID primary keys, enums, timestamps, and integer money values are first-class in PostgreSQL.
5. Prisma supports PostgreSQL as a first-class target.
6. PostgreSQL is open source, widely hosted, and suitable for both local development and production.

## Why not another database

| Alternative | Why it is not used |
| --- | --- |
| MySQL or MariaDB | Usable relational databases, but PostgreSQL is the chosen store and has stronger constraint and transactional defaults for this ledger. |
| SQLite | Fine for a local prototype, weak as the production system of record for concurrent membership and expense writes. |
| MongoDB | The domain is relational. Document storage would push joins, uniqueness, and transactions into application code. |
| Prisma Postgres as a required product | Hosting can use any PostgreSQL provider. The requirement is PostgreSQL itself, not one vendor. |

## Technical requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| TDR-DB-01 | PostgreSQL is the system of record for users, Qattahs, memberships, invitations, expenses, shares, votes, and email tokens. Login JWTs are not stored in a sessions table. | Must |
| TDR-DB-02 | Production and local development run PostgreSQL 19, or PostgreSQL 18.7 only if 19 is unavailable on the host. | Must |
| TDR-DB-03 | Primary keys are UUIDs. | Must |
| TDR-DB-04 | Email values are stored lowercase and uniquely constrained. | Must |
| TDR-DB-05 | Money is stored as integer piasters. | Must |
| TDR-DB-06 | Schema changes are applied through Prisma migrations. | Must |
| TDR-DB-07 | Multi-step writes that must stay consistent run in a database transaction. | Must |
| TDR-DB-08 | Foreign keys enforce relations between users, Qattahs, memberships, invitations, expenses, shares, and votes. | Must |
| TDR-DB-09 | A uniqueness rule prevents two active or pending memberships for the same email on the same Qattah. | Must |
| TDR-DB-10 | The application connects through `DATABASE_URL`. | Must |

## Acceptance

This requirement is met when every persistent Qattah record is stored in PostgreSQL, relational constraints are enforced by the database, and money-changing writes use transactions.
