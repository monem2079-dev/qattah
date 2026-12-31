# 07 — HTTP API

## Requirement

Qattah exposes a JSON HTTP API. Product routes and payloads follow the PRDs. Authentication uses JWT bearer tokens.

## Version

The API has no separate package version. It is versioned with the NestJS application. The first release is the unversioned `/api` surface described in the PRDs.

## Why a JSON API

A JSON API is required because:

1. The first release has no frontend in this repository.
2. Any later web or mobile client can use the same endpoints.
3. Auth, Qattah, invitation, and expense product actions can be tested with HTTP. A test may set an invitation `expires_at` in the past, because the API has no clock control.

## Technical requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| TDR-API-01 | The HTTP API follows the routes and payloads in the PRD API contract. | Must |
| TDR-API-02 | Login returns a JWT. Protected routes require `Authorization: Bearer <jwt>`. Application auth routes remain for register, verify email, resend verification, forgot password, and reset password. | Must |
| TDR-API-03 | Authorization is enforced on the server for every Qattah, invitation, expense, and balance operation. | Must |
| TDR-API-04 | Equal-split calculation, manual-split validation, vote completion, and balance calculation run on the server. | Must |
| TDR-API-05 | API errors use a stable machine-readable code and a human-readable message. | Must |
| TDR-API-06 | A caller who is not a full member of a Qattah cannot read or change that Qattah. | Must |
| TDR-API-07 | Request and response bodies are JSON. | Must |

## Acceptance

This requirement is met when the PRD flows can be completed through HTTP, login returns a JWT, and product calculations stay on the server. First-release acceptance tests drive product actions through HTTP. They may set an invitation `expires_at` in the past and may delete rows after a test.
