# Qattah database design

This document is the database design for Qattah. It is a design document, not a migration and not application code.

Product rules live in [`PRDs/`](../PRDs/README.md). Stack rules live in [`TDRs/`](../TDRs/README.md). Layering lives in [`architecture.md`](./architecture.md).

## 1. Design goals

- PostgreSQL is the system of record.
- Prisma migrations will implement this design later.
- Every persistent record has a UUID primary key.
- Money is stored as integer piasters.
- Emails are stored lowercase.
- Shares stay on a membership, so a pending invitee can receive amounts before registration.
- Balances are calculated from approved expenses. They are not stored as a separate ledger table.
- Authentication uses JWT. There is no `sessions` table.

## 2. Engine and conventions

| Item | Choice |
| --- | --- |
| Database | PostgreSQL 19 |
| ORM | Prisma ORM 7 |
| Primary keys | `UUID`, default `gen_random_uuid()` |
| Time | `TIMESTAMPTZ` |
| Dates | `DATE` |
| Money | `INTEGER` piasters |
| Names | `snake_case` tables and columns |
| Deletes | Restrict by default. History stays queryable. |

`pgcrypto` or PostgreSQL native `gen_random_uuid()` is required for UUID defaults.

## 3. Entity relationship overview

```text
users 1---* email_tokens
users 1---* qattahs                 (as owner)
users 1---* memberships             (optional until registration)

qattahs 1---* memberships
qattahs 1---* invitations
qattahs 1---* expenses

memberships 1---* invitations
memberships 1---* expenses          (as payer)
memberships 1---* expense_shares
memberships 1---* expense_votes

expenses 1---* expense_shares
expenses 1---* expense_votes
```

```mermaid
erDiagram
  users ||--o{ email_tokens : has
  users ||--o{ qattahs : owns
  users ||--o{ memberships : joins
  qattahs ||--o{ memberships : contains
  qattahs ||--o{ invitations : has
  qattahs ||--o{ expenses : has
  memberships ||--o{ invitations : receives
  memberships ||--o{ expenses : pays
  memberships ||--o{ expense_shares : owes
  memberships ||--o{ expense_votes : casts
  expenses ||--o{ expense_shares : splits_into
  expenses ||--o{ expense_votes : reviewed_by

  users {
    uuid id PK
    text name
    text email UK
    timestamptz email_verified_at
    text password_hash
    user_status status
    timestamptz created_at
    timestamptz updated_at
  }

  email_tokens {
    uuid id PK
    uuid user_id FK
    email_token_type type
    text token_hash UK
    timestamptz expires_at
    timestamptz used_at
    timestamptz created_at
  }

  qattahs {
    uuid id PK
    text name
    text description
    char currency
    uuid owner_id FK
    timestamptz created_at
    timestamptz updated_at
  }

  memberships {
    uuid id PK
    uuid qattah_id FK
    uuid user_id FK
    text email
    membership_role role
    membership_status status
    uuid invited_by FK
    timestamptz joined_at
    timestamptz created_at
    timestamptz updated_at
  }

  invitations {
    uuid id PK
    uuid membership_id FK
    uuid qattah_id FK
    text email
    uuid invited_by FK
    text token_hash UK
    invitation_status status
    timestamptz expires_at
    timestamptz responded_at
    timestamptz created_at
  }

  expenses {
    uuid id PK
    uuid qattah_id FK
    uuid created_by FK
    uuid paid_by_membership_id FK
    text description
    int amount_piasters
    date expense_date
    split_type split_type
    expense_status status
    int version
    timestamptz created_at
    timestamptz updated_at
  }

  expense_shares {
    uuid id PK
    uuid expense_id FK
    uuid membership_id FK
    int amount_piasters
    timestamptz created_at
  }

  expense_votes {
    uuid id PK
    uuid expense_id FK
    uuid membership_id FK
    int expense_version
    vote_decision decision
    timestamptz created_at
  }
```

## 4. Enums

```sql
CREATE TYPE user_status AS ENUM ('pending_verification', 'active');
CREATE TYPE email_token_type AS ENUM ('email_verification', 'password_reset');
CREATE TYPE membership_role AS ENUM ('owner', 'member');
CREATE TYPE membership_status AS ENUM ('pending', 'active', 'rejected', 'expired');
CREATE TYPE invitation_status AS ENUM ('pending', 'accepted', 'rejected', 'expired');
CREATE TYPE split_type AS ENUM ('equal', 'manual');
CREATE TYPE expense_status AS ENUM ('pending_approval', 'approved', 'rejected');
CREATE TYPE vote_decision AS ENUM ('approved', 'rejected');
```

## 5. Tables

### 5.1 `users`

Stores accounts. Login issues a JWT. No session row is stored.

```text
┌─────────────────────────────────────────────┐
│ users                                       │
├──────────────────┬─────────────────┬────────┤
│ column           │ type            │ key    │
├──────────────────┼─────────────────┼────────┤
│ id               │ UUID            │ PK     │
│ name             │ TEXT            │        │
│ email            │ TEXT            │ UK     │
│ email_verified_at│ TIMESTAMPTZ     │        │
│ password_hash    │ TEXT            │        │
│ status           │ user_status     │        │
│ created_at       │ TIMESTAMPTZ     │        │
│ updated_at       │ TIMESTAMPTZ     │        │
└──────────────────┴─────────────────┴────────┘
```

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| id | UUID | no | Primary key |
| name | TEXT | yes | Optional display name |
| email | TEXT | no | Unique, lowercase |
| email_verified_at | TIMESTAMPTZ | yes | Set when the account becomes active |
| password_hash | TEXT | no | Argon2id hash of the password |
| status | user_status | no | Default `pending_verification` |
| created_at | TIMESTAMPTZ | no | Default `now()` |
| updated_at | TIMESTAMPTZ | no | Default `now()` |

Constraints and indexes:

- `PRIMARY KEY (id)`
- `UNIQUE (email)`
- `CHECK (email = lower(email))`
- `CHECK (char_length(email) >= 3)`

`email_verified_at` and `status` move together: confirmation sets `status = 'active'` and `email_verified_at = now()`. After login, the API returns a JWT. The database does not store that JWT.

### 5.2 `email_tokens`

Application tokens for email confirmation and password reset. Only the hash is stored.

```text
┌─────────────────────────────────────────────┐
│ email_tokens                                │
├──────────────────┬─────────────────┬────────┤
│ column           │ type            │ key    │
├──────────────────┼─────────────────┼────────┤
│ id               │ UUID            │ PK     │
│ user_id          │ UUID            │ FK     │
│ type             │ email_token_type│        │
│ token_hash       │ TEXT            │ UK     │
│ expires_at       │ TIMESTAMPTZ     │        │
│ used_at          │ TIMESTAMPTZ     │        │
│ created_at       │ TIMESTAMPTZ     │        │
└──────────────────┴─────────────────┴────────┘
```

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| id | UUID | no | Primary key |
| user_id | UUID | no | FK to `users.id` |
| type | email_token_type | no | `email_verification` or `password_reset` |
| token_hash | TEXT | no | Unique SHA-256 hex hash of the raw token |
| expires_at | TIMESTAMPTZ | no | Verification: 24 hours. Reset: 1 hour |
| used_at | TIMESTAMPTZ | yes | Set when consumed |
| created_at | TIMESTAMPTZ | no | Default `now()` |

Constraints and indexes:

- `PRIMARY KEY (id)`
- `UNIQUE (token_hash)`
- `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- `INDEX (user_id, type)`
- `INDEX (expires_at)`

### 5.3 `qattahs`

A shared ledger.

```text
┌─────────────────────────────────────────────┐
│ qattahs                                     │
├──────────────────┬─────────────────┬────────┤
│ column           │ type            │ key    │
├──────────────────┼─────────────────┼────────┤
│ id               │ UUID            │ PK     │
│ name             │ TEXT            │        │
│ description      │ TEXT            │        │
│ currency         │ CHAR(3)         │        │
│ owner_id         │ UUID            │ FK     │
│ created_at       │ TIMESTAMPTZ     │        │
│ updated_at       │ TIMESTAMPTZ     │        │
└──────────────────┴─────────────────┴────────┘
```

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| id | UUID | no | Primary key |
| name | TEXT | no | 2 to 80 characters |
| description | TEXT | yes | Optional |
| currency | CHAR(3) | no | Default `'EGP'` |
| owner_id | UUID | no | FK to `users.id` |
| created_at | TIMESTAMPTZ | no | Default `now()` |
| updated_at | TIMESTAMPTZ | no | Default `now()` |

Constraints and indexes:

- `PRIMARY KEY (id)`
- `FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT`
- `CHECK (char_length(name) BETWEEN 2 AND 80)`
- `CHECK (currency = 'EGP')`
- `INDEX (owner_id)`

### 5.4 `memberships`

A person on a Qattah. The person may already have an account, or only an invited email.

```text
┌─────────────────────────────────────────────┐
│ memberships                                 │
├──────────────────┬──────────────────┬───────┤
│ column           │ type             │ key   │
├──────────────────┼──────────────────┼───────┤
│ id               │ UUID             │ PK    │
│ qattah_id        │ UUID             │ FK    │
│ user_id          │ UUID             │ FK    │
│ email            │ TEXT             │ UK*   │
│ role             │ membership_role  │       │
│ status           │ membership_status│       │
│ invited_by       │ UUID             │ FK    │
│ joined_at        │ TIMESTAMPTZ      │       │
│ created_at       │ TIMESTAMPTZ      │       │
│ updated_at       │ TIMESTAMPTZ      │       │
└──────────────────┴──────────────────┴───────┘
UK* = unique open membership on (qattah_id, email)
      when status is pending or active
```

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| id | UUID | no | Primary key |
| qattah_id | UUID | no | FK to `qattahs.id` |
| user_id | UUID | yes | Empty until the invitee has a confirmed account |
| email | TEXT | no | Lowercase member or invitee email |
| role | membership_role | no | `owner` or `member` |
| status | membership_status | no | `pending`, `active`, `rejected`, `expired` |
| invited_by | UUID | yes | FK to `users.id`. Empty for the owner |
| joined_at | TIMESTAMPTZ | yes | Set when status becomes `active` |
| created_at | TIMESTAMPTZ | no | Default `now()` |
| updated_at | TIMESTAMPTZ | no | Default `now()` |

Constraints and indexes:

- `PRIMARY KEY (id)`
- `FOREIGN KEY (qattah_id) REFERENCES qattahs(id) ON DELETE CASCADE`
- `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT`
- `FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE SET NULL`
- `CHECK (email = lower(email))`
- `UNIQUE (qattah_id, user_id)` where `user_id IS NOT NULL` is not enough alone, because pending invitees have no user id
- Partial unique index:

```sql
CREATE UNIQUE INDEX memberships_qattah_email_open_uidx
  ON memberships (qattah_id, email)
  WHERE status IN ('pending', 'active');
```

This allows a later re-invite after `rejected` or `expired`, and still blocks two open memberships for the same email on the same Qattah.

Additional indexes:

- `INDEX (qattah_id, status)`
- `INDEX (user_id)`
- `INDEX (email)`

Owner rule: each Qattah has exactly one `role = 'owner'` membership, and that membership is `active`.

### 5.5 `invitations`

A join request bound to a pending membership.

```text
┌─────────────────────────────────────────────┐
│ invitations                                 │
├──────────────────┬──────────────────┬───────┤
│ column           │ type             │ key   │
├──────────────────┼──────────────────┼───────┤
│ id               │ UUID             │ PK    │
│ membership_id    │ UUID             │ FK,UK │
│ qattah_id        │ UUID             │ FK    │
│ email            │ TEXT             │ UK*   │
│ invited_by       │ UUID             │ FK    │
│ token_hash       │ TEXT             │ UK    │
│ status           │ invitation_status│       │
│ expires_at       │ TIMESTAMPTZ      │       │
│ responded_at     │ TIMESTAMPTZ      │       │
│ created_at       │ TIMESTAMPTZ      │       │
└──────────────────┴──────────────────┴───────┘
UK* = unique pending invitation on (qattah_id, email)
```

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| id | UUID | no | Primary key |
| membership_id | UUID | no | FK to `memberships.id` |
| qattah_id | UUID | no | FK to `qattahs.id` |
| email | TEXT | no | Lowercase invited email |
| invited_by | UUID | no | FK to `users.id` |
| token_hash | TEXT | no | Unique hash of the invitation token |
| status | invitation_status | no | Default `pending` |
| expires_at | TIMESTAMPTZ | no | Created at + 14 days |
| responded_at | TIMESTAMPTZ | yes | Accept, reject, or auto-accept time. Left empty when the invitation expires |
| created_at | TIMESTAMPTZ | no | Default `now()` |

Constraints and indexes:

- `PRIMARY KEY (id)`
- `UNIQUE (token_hash)`
- `UNIQUE (membership_id)`
- `FOREIGN KEY (membership_id) REFERENCES memberships(id) ON DELETE CASCADE`
- `FOREIGN KEY (qattah_id) REFERENCES qattahs(id) ON DELETE CASCADE`
- `FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE RESTRICT`
- `CHECK (email = lower(email))`
- Partial unique index for one open invitation per email on a Qattah:

```sql
CREATE UNIQUE INDEX invitations_qattah_email_pending_uidx
  ON invitations (qattah_id, email)
  WHERE status = 'pending';
```

Additional indexes:

- `INDEX (email, status)`
- `INDEX (qattah_id, status)`
- `INDEX (expires_at)`

### 5.6 `expenses`

A spent amount on a Qattah.

```text
┌──────────────────────────────────────────────────┐
│ expenses                                         │
├────────────────────────┬────────────────┬────────┤
│ column                 │ type           │ key    │
├────────────────────────┼────────────────┼────────┤
│ id                     │ UUID           │ PK     │
│ qattah_id              │ UUID           │ FK     │
│ created_by             │ UUID           │ FK     │
│ paid_by_membership_id  │ UUID           │ FK     │
│ description            │ TEXT           │        │
│ amount_piasters        │ INTEGER        │        │
│ expense_date           │ DATE           │        │
│ split_type             │ split_type     │        │
│ status                 │ expense_status │        │
│ version                │ INTEGER        │        │
│ created_at             │ TIMESTAMPTZ    │        │
│ updated_at             │ TIMESTAMPTZ    │        │
└────────────────────────┴────────────────┴────────┘
```

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| id | UUID | no | Primary key |
| qattah_id | UUID | no | FK to `qattahs.id` |
| created_by | UUID | no | FK to `users.id` |
| paid_by_membership_id | UUID | no | FK to `memberships.id` |
| description | TEXT | no | |
| amount_piasters | INTEGER | no | Greater than 0 |
| expense_date | DATE | no | |
| split_type | split_type | no | `equal` or `manual` |
| status | expense_status | no | Default `pending_approval` |
| version | INTEGER | no | Starts at 1, increments on edit |
| created_at | TIMESTAMPTZ | no | Default `now()` |
| updated_at | TIMESTAMPTZ | no | Default `now()` |

Constraints and indexes:

- `PRIMARY KEY (id)`
- `FOREIGN KEY (qattah_id) REFERENCES qattahs(id) ON DELETE CASCADE`
- `FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT`
- `FOREIGN KEY (paid_by_membership_id) REFERENCES memberships(id) ON DELETE RESTRICT`
- `CHECK (amount_piasters > 0)`
- `CHECK (char_length(description) BETWEEN 1 AND 200)`
- `CHECK (version >= 1)`
- `INDEX (qattah_id, status)`
- `INDEX (qattah_id, expense_date DESC)`
- `INDEX (paid_by_membership_id)`
- `INDEX (created_by)`

The payer membership must belong to the same `qattah_id`. That rule is enforced in the service, and can be reinforced later with a composite foreign key if needed.

### 5.7 `expense_shares`

One row per participant on an expense. The share stays on `membership_id` even while that membership is pending.

```text
┌─────────────────────────────────────────────┐
│ expense_shares                              │
├──────────────────┬─────────────────┬────────┤
│ column           │ type            │ key    │
├──────────────────┼─────────────────┼────────┤
│ id               │ UUID            │ PK     │
│ expense_id       │ UUID            │ FK,UK* │
│ membership_id    │ UUID            │ FK,UK* │
│ amount_piasters  │ INTEGER         │        │
│ created_at       │ TIMESTAMPTZ     │        │
└──────────────────┴─────────────────┴────────┘
UK* = unique together on (expense_id, membership_id)
```

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| id | UUID | no | Primary key |
| expense_id | UUID | no | FK to `expenses.id` |
| membership_id | UUID | no | FK to `memberships.id` |
| amount_piasters | INTEGER | no | Zero or greater |
| created_at | TIMESTAMPTZ | no | Default `now()` |

Constraints and indexes:

- `PRIMARY KEY (id)`
- `UNIQUE (expense_id, membership_id)`
- `FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE`
- `FOREIGN KEY (membership_id) REFERENCES memberships(id) ON DELETE RESTRICT`
- `CHECK (amount_piasters >= 0)`
- `INDEX (membership_id)`

The sum of shares for an expense must equal `expenses.amount_piasters`. PostgreSQL cannot easily enforce that sum with a simple check constraint, so the service validates it inside the same transaction that writes the shares.

### 5.8 `expense_votes`

One vote per full member per expense version.

```text
┌─────────────────────────────────────────────┐
│ expense_votes                               │
├──────────────────┬─────────────────┬────────┤
│ column           │ type            │ key    │
├──────────────────┼─────────────────┼────────┤
│ id               │ UUID            │ PK     │
│ expense_id       │ UUID            │ FK,UK* │
│ membership_id    │ UUID            │ FK,UK* │
│ expense_version  │ INTEGER         │ UK*    │
│ decision         │ vote_decision   │        │
│ created_at       │ TIMESTAMPTZ     │        │
└──────────────────┴─────────────────┴────────┘
UK* = unique together on (expense_id, membership_id, expense_version)
```

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| id | UUID | no | Primary key |
| expense_id | UUID | no | FK to `expenses.id` |
| membership_id | UUID | no | FK to `memberships.id` |
| expense_version | INTEGER | no | Must match the expense version being voted |
| decision | vote_decision | no | `approved` or `rejected` |
| created_at | TIMESTAMPTZ | no | Default `now()` |

Constraints and indexes:

- `PRIMARY KEY (id)`
- `UNIQUE (expense_id, membership_id, expense_version)`
- `FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE`
- `FOREIGN KEY (membership_id) REFERENCES memberships(id) ON DELETE RESTRICT`
- `CHECK (expense_version >= 1)`
- `INDEX (expense_id, expense_version)`
- `INDEX (membership_id)`

Only `active` memberships may vote. Pending invitees have no vote rows.

## 6. Why there is no balances table

A balance is derived:

```text
paid = SUM(approved expenses paid by this membership)
owed = SUM(shares of approved expenses for this membership)
balance = paid - owed
```

Storing balances would create a second source of truth. The first release calculates balances from `expenses` and `expense_shares` where `expenses.status = 'approved'`. The calculation includes every membership row on the Qattah, including `rejected` and `expired` memberships, so the sum of balances stays zero. Qattah detail still returns only `active` and `pending` memberships.

Useful supporting indexes for that calculation:

- `expenses (qattah_id, status)`
- `expense_shares (membership_id)`
- `expenses (paid_by_membership_id)`

## 7. Lifecycle writes

### 7.1 Register

Insert `users` with `status = 'pending_verification'`.
Insert `email_tokens` of type `email_verification`.

### 7.2 Confirm email

In one transaction:

1. Mark the verification token used.
2. Set `users.status = 'active'` and `users.email_verified_at = now()`.
3. Find memberships with the same email, `status = 'pending'`, and `user_id` empty or already equal to `users.id`.
4. Skip a membership whose related invitation is still `pending` and past `expires_at`. Leave those rows pending for later expiry writes.
5. Set those memberships to `user_id = users.id`, `status = 'active'`, `joined_at = now()`.
6. Set related invitations to `accepted` and `responded_at = now()`.

Shares are not copied. They already point at `membership_id`.

### 7.2.1 Resend verification

If the email belongs to a `pending_verification` account, insert a new `email_verification` token and mark earlier unused verification tokens for that user used. If the email is unknown or the account is already `active`, write nothing.

### 7.2.2 Forgot password

If the email belongs to an `active` account, insert a new `password_reset` token that expires in 1 hour and mark earlier unused password-reset tokens for that user used. If the email is unknown or the account is still `pending_verification`, write nothing.

### 7.2.3 Reset password

In one transaction:

1. Mark the reset token used.
2. Store the new Argon2id `users.password_hash`.

Do not change `users.status` or `users.email_verified_at`.

### 7.3 Create Qattah

In one transaction:

1. Insert `qattahs` with currency `EGP`.
2. Insert owner `memberships` row with `user_id` and lowercase `email` from the creator, `role = 'owner'`, `status = 'active'`, `joined_at = now()`, and empty `invited_by`.

### 7.4 Invite

In one transaction:

1. If a still-`pending` invitation for that email on the Qattah is past `expires_at`, expire that invitation and membership first, using the expiry writes in 7.5.1.
2. Reject the write if an open membership already exists for that email on the Qattah.
3. Insert `memberships` with lowercase `email`, `role = 'member'`, `status = 'pending'`, `invited_by` set to the caller, and empty `joined_at`.
4. Insert `invitations` with lowercase `email`, `status = 'pending'`, a token hash, `invited_by` set to the caller, and `expires_at` 14 days after creation.

If the email belongs to an `active` user, `memberships.user_id` may be filled immediately, but `status` stays `pending` until that user accepts. If the email has no account, or the account is still `pending_verification`, leave `memberships.user_id` empty.

A later invite is allowed after the previous membership is `rejected` or `expired`.

### 7.4.1 Resend invitation

If the invitation is still `pending` and not past `expires_at`, replace `invitations.token_hash` and keep `expires_at`. If the invitation is still `pending` and past `expires_at`, write nothing and leave the rows pending.

### 7.5 Accept or reject invitation

Accept, in one transaction:

- `invitations.status = 'accepted'`
- `invitations.responded_at = now()`
- `memberships.status = 'active'`
- `memberships.joined_at = now()`

Reject, in one transaction:

- `invitations.status = 'rejected'`
- `invitations.responded_at = now()`
- `memberships.status = 'rejected'`
- Delete that membership's shares on expenses that are still `pending_approval`
- Leave expense status and votes unchanged

Rejected and expired memberships stay in the table so history and old approved shares remain intact.

### 7.5.1 Expire invitation

Expire a still-`pending` invitation that is past `expires_at`, in one transaction:

- `invitations.status = 'expired'`
- Leave `invitations.responded_at` empty
- `memberships.status = 'expired'`
- Delete that membership's shares on expenses that are still `pending_approval`
- Leave approved shares, expense status, and votes unchanged
- Keep the membership row

Inspect, list, accept, reject, create, and the daily cleanup job use these writes. Resend and email confirmation do not.

### 7.6 Create expense

In one transaction:

1. Insert `expenses` as `pending_approval`, `version = 1`.
2. Insert `expense_shares`.
3. Insert the creator vote as `approved` for version 1.
4. If every current active member has approved, set the expense to `approved`. A one-member Qattah approves immediately.

### 7.7 Vote or edit expense

Vote and edit lock the expense row, then:

- Vote inserts `expense_votes` for the current version.
- Any reject sets `expenses.status = 'rejected'`.
- All current active members approving sets `expenses.status = 'approved'`.
- Edit uses current `active` and `pending` memberships, keeps the current payer when `paid_by_membership_id` is omitted, deletes every current share, inserts a share for every current open membership, increments `version`, returns status to `pending_approval`, and writes a new creator approval for the new version.
- If every current active member has approved after the edit, set the expense to `approved`. A remaining one-member Qattah approves immediately.

Old votes remain stored against the old version and are ignored.

## 8. Integrity rules the database enforces

| Rule | Enforcement |
| --- | --- |
| One account per email | `UNIQUE (users.email)` |
| Emails stored lowercase | `CHECK (email = lower(email))` |
| One open membership per email on a Qattah | Partial unique index on `memberships` |
| One owner membership per Qattah | Partial unique index on `memberships (qattah_id)` where `role = 'owner'` |
| One pending invitation per email on a Qattah | Partial unique index on `invitations` |
| One share per membership per expense | `UNIQUE (expense_id, membership_id)` |
| One vote per member per expense version | `UNIQUE (expense_id, membership_id, expense_version)` |
| Expense amount positive | `CHECK (amount_piasters > 0)` |
| Share amount not negative | `CHECK (amount_piasters >= 0)` |
| Qattah name length | `CHECK (char_length(name) BETWEEN 2 AND 80)` |
| Currency fixed to EGP | `CHECK (currency = 'EGP')` |

## 9. Integrity rules the service enforces

These stay in services because they depend on current membership state or multi-row sums:

- Only an `active` user can sign in.
- Only an `active` member can read or write a Qattah.
- A user cannot invite their own email.
- Manual shares sum to the expense amount.
- Equal split participants are current `active` + `pending` memberships.
- Only `active` memberships vote.
- An approved expense cannot be edited.
- Pending or rejected expenses do not enter balances.
- Payer membership belongs to the same Qattah.

## 10. Suggested Prisma model names

When implementation starts, Prisma models should map to these tables:

| Prisma model | Table |
| --- | --- |
| `User` | `users` |
| `EmailToken` | `email_tokens` |
| `Qattah` | `qattahs` |
| `Membership` | `memberships` |
| `Invitation` | `invitations` |
| `Expense` | `expenses` |
| `ExpenseShare` | `expense_shares` |
| `ExpenseVote` | `expense_votes` |

Repositories in [`architecture.md`](./architecture.md) read and write these tables. Controllers never query them directly.

## 11. Out of scope for this design

- Settlement or payment tables
- Multi-currency amounts
- Soft-delete of users
- Stored balance snapshots
- Audit-log tables
- A `sessions` table
- Server-side session storage for login
- JWT persistence in PostgreSQL

## 12. Acceptance

This database design is accepted when:

1. Every PRD entity has a table.
2. Authentication does not depend on a `sessions` table. Login uses JWT.
3. Pending invitee shares can be stored before registration.
4. Open membership uniqueness is enforced.
5. Expense votes are versioned.
6. Balances can be calculated from approved expenses and shares alone.
