# 10 — Local development

## Requirement

A developer can run the Qattah API locally against PostgreSQL, with Prisma migrations and NestJS JWT configuration.

## Version

Local tools must match the locked stack:

| Tool | Version |
| --- | --- |
| Node.js | 22 or newer |
| NestJS | `12.8.0`, or a later `12.8.x` patch |
| PostgreSQL | 19, or 18.7 if 19 is unavailable locally |
| Local PostgreSQL runtime | Docker Compose |
| Prisma ORM | `7.10.1` |
| NestJS JWT | `@nestjs/jwt@12.0.6` |

## Why this matters

Local development requirements exist so the API can be built and tested before any hosted environment is ready. The first release has no frontend, so local verification is HTTP against the NestJS server.

## Technical requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| TDR-DEV-01 | A developer can run PostgreSQL locally with Docker Compose and connect Prisma to it through `DATABASE_URL`. | Must |
| TDR-DEV-02 | The repository documents the required environment variables, including `DATABASE_URL`, `JWT_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `MAIL_FROM`. SMTP credentials stay in environment variables. | Must |
| TDR-DEV-03 | Prisma migrations can create the schema from an empty database. | Must |
| TDR-DEV-04 | The NestJS development server can serve the API locally. After local environment setup, startup requires `DATABASE_URL`, `JWT_SECRET`, and the SMTP mail variables. NestJS reads configuration through `@nestjs/config`. | Must |
| TDR-DEV-05 | Local setup does not require a frontend. | Must |

## Acceptance

This requirement is met when a developer can start PostgreSQL, apply Prisma migrations, start NestJS, and call the API locally.
