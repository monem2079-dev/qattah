# 01 — NestJS

## Requirement

Qattah is built with NestJS. The first release is an API-only NestJS application. A frontend is out of scope.

The code architecture is Controller -> Service -> Repository. NestJS is the framework that hosts those layers.

## Version

| Item | Value |
| --- | --- |
| Package | `@nestjs/core` and `@nestjs/common` |
| Required version | `12.8.0` |
| npm tag | `latest` on 31 December 2026 |
| Allowed updates | Later `12.8.x` patches |
| HTTP adapter | `@nestjs/platform-express` `12.8.0`, or a later `12.8.x` patch |
| Scheduler | `@nestjs/schedule` `12.0.5`, or a later `12.0.x` patch |
| Node.js requirement | `>= 20` |

The project uses NestJS `12.8.0`, or a later patch on the `12.8.x` line.

## Why NestJS

NestJS is the application framework because:

1. The project is API-only. NestJS is built for backend HTTP APIs, not for pages or UI.
2. NestJS has a native Controller layer, which matches the chosen Controller -> Service -> Repository architecture.
3. NestJS modules keep auth, Qattahs, invitations, and expenses separated without inventing a custom framework.
4. Guards, pipes, and interceptors fit JWT checks, request validation, and error mapping.
5. NestJS uses TypeScript by default, which matches the rest of the stack.

## Why not another framework

| Alternative | Why it is not used |
| --- | --- |
| Next.js | Next.js is a strong full-stack and frontend framework. This project is API-only and wants explicit controllers, so NestJS is the better fit. |
| Express or Fastify alone | They can serve an API, but they do not provide the Controller / Service / module structure NestJS already has. |
| A frontend-first app | The first release has no UI. Pages are out of scope. |

## Technical requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| TDR-NEST-01 | The application is a NestJS project on version `12.8.0` or a later `12.8.x` patch. | Must |
| TDR-NEST-02 | HTTP endpoints are NestJS controllers and return JSON. | Must |
| TDR-NEST-03 | Controllers call services. Services call repositories. Repositories talk to Prisma. | Must |
| TDR-NEST-04 | Request validation runs before controller logic reaches a service. | Must |
| TDR-NEST-05 | Protected controllers verify the JWT through a NestJS guard and reject unauthenticated callers. | Must |
| TDR-NEST-06 | Local development uses the standard NestJS development server. | Must |
| TDR-NEST-07 | Production uses the standard NestJS build and start commands. | Must |
| TDR-NEST-08 | No UI pages are required for the first release. | Must |
| TDR-NEST-09 | The daily invitation cleanup job uses `@nestjs/schedule` `12.0.5`, or a later `12.0.x` patch, and runs at 00:00 UTC. | Must |

## Acceptance

This requirement is met when the repository is a NestJS `12.8.x` API, controllers call services, and no Next.js application is introduced.
