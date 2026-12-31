# 05 — TypeScript

## Requirement

Qattah application code is written in TypeScript.

## Version

| Item | Value |
| --- | --- |
| Typecheck package | `@typescript/native` as `npm:typescript@7.1.2` |
| Nest CLI package | `typescript` as `npm:@typescript/typescript6@^6.0.2` |
| Required typecheck version | `7.1.2` or a later TypeScript 7 release compatible with NestJS `12.x` |
| Why both packages | Nest CLI `12.1.0` needs the TypeScript 6 compiler API. TypeScript 7 is used for `tsc` typecheck. |
| Checked on | 31 December 2026 |

## Why TypeScript

TypeScript is required because:

1. NestJS, Prisma, and NestJS JWT modules all provide first-class TypeScript support.
2. API payloads, Prisma models, and JWT claims benefit from static types.
3. Split amounts, membership states, and expense statuses are easy to misuse in untyped JavaScript.
4. The compiler catches contract mistakes before the API is exercised.

## Why not plain JavaScript

JavaScript can run the same stack, but it would lose typed Prisma queries, typed controller payloads, and safer refactors. The project standard is TypeScript.

## Technical requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| TDR-TS-01 | Application source files use TypeScript. | Must |
| TDR-TS-02 | Typecheck uses TypeScript `7.1.2` or a later compatible TypeScript 7 release. Nest CLI scripts use TypeScript 6 installed as `typescript`. | Must |
| TDR-TS-03 | API request and response shapes are typed. | Must |
| TDR-TS-04 | Prisma-generated types are used for database models. | Must |
| TDR-TS-05 | `strict` type checking is enabled. | Must |

## Acceptance

This requirement is met when the NestJS project compiles as TypeScript, typecheck runs on TypeScript 7, Nest CLI scripts run on TypeScript 6, and the API and Prisma layers use typed models.
