# Qattah

Qattah is an API-only NestJS backend. This repository has no frontend.

## Requirements

- Node.js 22 or newer
- Docker Compose
- PostgreSQL 19, or PostgreSQL 18.7 only if 19 is unavailable

## Environment

Copy `.env.example` to `.env` and replace the placeholders. Do not commit `.env`.

| Variable | Purpose |
| --- | --- |
| `POSTGRES_PASSWORD` | Local Docker Compose password for user `qattah` |
| `DATABASE_URL` | PostgreSQL connection string. Required at NestJS startup |
| `JWT_SECRET` | JWT signing secret. Required at NestJS startup |
| `SMTP_HOST` | SMTP host. Required at NestJS startup |
| `SMTP_PORT` | SMTP port. Required at NestJS startup |
| `SMTP_USER` | SMTP username. Required at NestJS startup |
| `SMTP_PASSWORD` | SMTP password. Required at NestJS startup |
| `MAIL_FROM` | From address for outgoing mail. Required at NestJS startup |

Local `DATABASE_URL` uses user `qattah`, database `qattah`, host `localhost`, and port `5432`.

SMTP credentials stay in environment variables.

## Local PostgreSQL

```bash
docker compose up -d
```

## Prisma

Prisma CLI reads `DATABASE_URL` from `.env` through `prisma7.config.ts`.

Generate Prisma Client:

```bash
npx prisma generate
```

Apply migrations to the local database:

```bash
npx prisma migrate dev
```

The first migration adds CHECK constraints as raw SQL, because Prisma schema cannot declare CHECK constraints.

## Run

```bash
npm install
npx prisma generate
npx prisma migrate dev
npm run start:dev
```

The NestJS development server listens on port 3000. HTTP routes use the `/api` prefix. Startup requires `DATABASE_URL`, `JWT_SECRET`, and the SMTP mail variables.
