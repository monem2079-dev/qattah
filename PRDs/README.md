# Qattah — Product Design Documents (PRDs)

**Qattah** is a money-splitting API. A client registers with email and password, confirms the email, logs in, creates a Qattah ledger, invites people, adds expenses, and splits each expense equally or manually. Every full member can accept or reject an expense before it affects balances.

This repository delivers the backend API only. There is no frontend in scope. Any client — web, mobile, or API consumer — talks to the same HTTP endpoints.

These documents are the design source of truth until a later revision replaces them.

## Document index

| File | Contents |
| --- | --- |
| [01-product-overview.md](./01-product-overview.md) | Idea, goals, scope, terms, assumptions |
| [02-api-flows.md](./02-api-flows.md) | Registration, login, Qattah creation, invitations, expenses |
| [03-functional-requirements.md](./03-functional-requirements.md) | Testable requirements for every API capability |
| [04-data-model-and-rules.md](./04-data-model-and-rules.md) | Entities, states, split rules, approval rules |
| [05-system-and-api-design.md](./05-system-and-api-design.md) | Architecture, endpoints, emails, security |
| [06-api-contract.md](./06-api-contract.md) | Request and response shapes, error codes, auth |
| [07-implementation-plan.md](./07-implementation-plan.md) | Build phases, acceptance criteria, out of scope |

## Core design decisions

1. The core unit is a **Qattah**: a shared money ledger for a group, not a one-time outing.
2. Invitations go out by email. If the person has no account, the email asks them to register. If they already have an account, they accept or reject through the API.
3. Shares assigned to a pending invitee move onto that person's account as soon as they complete registration with the same email.
4. An expense is split **manually** with exact amounts, or **equally** across current Qattah participants.
5. An expense stays pending until every current full member accepts it. Any rejection stops the expense and keeps it out of balances.
6. The default currency is Egyptian Pound. Amounts are stored in piasters so splits stay exact.
7. The product surface is a JSON REST API. Authentication uses JWT bearer tokens. Emails carry tokens that a client submits back to the API. There is no sessions table.

## Project status

The repository currently contains these PRDs only. The next step after this design is approved is API implementation, following [the implementation plan](./07-implementation-plan.md).
