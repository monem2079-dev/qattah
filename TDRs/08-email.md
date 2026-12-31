# 08 — Email

## Requirement

Qattah sends transactional email for registration confirmation, registration invitation, join invitation, and password reset.

## Version

| Item | Value |
| --- | --- |
| Provider | SMTP |
| Why this choice | The first implementation sends mail through SMTP. Domain rules stay independent of the provider. |
| Not locked as a product | A later provider change still goes through the mail module |

The first implementation uses SMTP.

## Why email is required

Email is required because:

1. The PRDs require email confirmation before login.
2. People with no account receive a Qattah invitation by email.
3. Existing users also receive an invitation email.
4. Password reset is part of account recovery.

## Technical requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| TDR-MAIL-01 | The system sends registration confirmation, registration invitation, join invitation, and password-reset emails. | Must |
| TDR-MAIL-02 | Email tokens are stored as SHA-256 hex hashes in PostgreSQL. The raw token is sent only in email. | Must |
| TDR-MAIL-03 | Email sending is isolated behind one server-side mail module so the provider can change without changing domain rules. | Must |
| TDR-MAIL-04 | SMTP credentials stay in environment variables: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `MAIL_FROM`. | Must |
| TDR-MAIL-05 | A failed send is logged without writing the raw token to logs. | Must |
| TDR-MAIL-06 | The first implementation sends mail through SMTP. | Must |

## Acceptance

This requirement is met when the four required emails can be sent from the API through SMTP, and token hashes are the only token values stored in PostgreSQL.
