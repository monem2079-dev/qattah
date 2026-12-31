# 04 — Data model and rules

## 1. Entities

### User

| Field | Type | Notes |
| --- | --- | --- |
| id | UUID | Identifier |
| name | string or null | Optional display name |
| email | string | Unique, lowercase |
| password_hash | string | Argon2id hash. Password is never stored in plain text |
| status | enum | `pending_verification` or `active` |
| email_verified_at | datetime or null | Confirmation time |
| created_at | datetime | |
| updated_at | datetime | |

### EmailToken

Used for email confirmation and password reset.

| Field | Type | Notes |
| --- | --- | --- |
| id | UUID | |
| user_id | UUID | |
| type | enum | `email_verification` or `password_reset` |
| token_hash | string | SHA-256 hex hash. The raw token is sent only in email |
| expires_at | datetime | |
| used_at | datetime or null | |
| created_at | datetime | |

### Qattah

| Field | Type | Notes |
| --- | --- | --- |
| id | UUID | |
| name | string | |
| description | string or null | |
| currency | string | Fixed `EGP` in the first release |
| owner_id | UUID | Creating user |
| created_at | datetime | |
| updated_at | datetime | |

### Membership

A membership represents a person on the Qattah, whether a full account or an invited email.

| Field | Type | Notes |
| --- | --- | --- |
| id | UUID | |
| qattah_id | UUID | |
| user_id | UUID or null | Empty while the person has not registered |
| email | string | Member or invitee email |
| role | enum | `owner` or `member` |
| status | enum | `pending`, `active`, `rejected`, or `expired` |
| invited_by | UUID or null | Empty for the owner |
| joined_at | datetime or null | |
| created_at | datetime | |
| updated_at | datetime | |

Important constraint: inside the same Qattah, one email has one membership that is neither rejected nor expired.

### Invitation

| Field | Type | Notes |
| --- | --- | --- |
| id | UUID | |
| membership_id | UUID | Related pending membership |
| qattah_id | UUID | |
| email | string | |
| invited_by | UUID | |
| token_hash | string | For the invitation token |
| status | enum | `pending`, `accepted`, `rejected`, or `expired` |
| expires_at | datetime | After 14 days |
| responded_at | datetime or null | Set on accept, reject, or automatic accept after email confirmation. Left empty when the invitation expires |
| created_at | datetime | |

### Expense

| Field | Type | Notes |
| --- | --- | --- |
| id | UUID | |
| qattah_id | UUID | |
| created_by | UUID | Member who recorded the expense |
| paid_by_membership_id | UUID | Who paid the amount |
| description | string | |
| amount_piasters | integer | Amount in piasters |
| expense_date | date | |
| split_type | enum | `equal` or `manual` |
| status | enum | `pending_approval`, `approved`, or `rejected` |
| version | integer | Increments on every edit that restarts voting |
| created_at | datetime | |
| updated_at | datetime | |

### ExpenseShare

| Field | Type | Notes |
| --- | --- | --- |
| id | UUID | |
| expense_id | UUID | |
| membership_id | UUID | Full member or pending invitee |
| amount_piasters | integer | Zero or greater |
| created_at | datetime | |

### ExpenseVote

| Field | Type | Notes |
| --- | --- | --- |
| id | UUID | |
| expense_id | UUID | |
| membership_id | UUID | Full member only |
| expense_version | integer | Vote is bound to the expense version |
| decision | enum | `approved` or `rejected` |
| created_at | datetime | |

Important constraint: one vote per membership per expense version.

## 2. Account states

```text
new registration
    -> pending_verification
email confirmation
    -> active
```

Only an `active` account can log in and use Qattah endpoints.

## 3. Invitation and membership states

```text
new invitation
    -> Invitation.pending + Membership.pending

existing user accepts
    -> Invitation.accepted + Membership.active

existing user rejects
    -> Invitation.rejected + Membership.rejected

person with no account registers and confirms the same email
    -> Invitation.accepted + Membership.active + user_id is bound

lifetime ends
    -> Invitation.expired + Membership.expired
    -> pending-approval shares for that membership are removed
    -> responded_at stays empty
```

## 4. Expense states

```text
expense created
    -> pending_approval
    -> creator vote = approved automatically

every full member accepted
    -> approved

any full member rejected
    -> rejected

pending or rejected expense edited
    -> version increments
    -> status returns to pending_approval
    -> shares are replaced from current active and pending memberships
    -> creator vote = approved automatically on the new version
    -> old votes stay stored and do not count for the new version
    -> if the creator is the only current full member, status becomes approved
```

An `approved` expense is locked for editing in the first release, so balances do not change after approval without a clear path.

## 5. Split rules

### Manual split

- The creator sets a share for each membership included in the expense.
- The shares must sum to `amount_piasters`.
- A membership omitted from the split has a zero share. A negative share is invalid.
- At least one share must be greater than zero.

### Equal split

Participants = every `active` membership + every `pending` membership at expense creation time, and again at edit time.

```text
base = amount_piasters / participant count    integer division
remainder = amount_piasters % participant count
```

Every participant receives `base`. The first `remainder` participants, ordered by `created_at` then `id`, receive one extra piaster.

Example: 10000 piasters across 3 people = 3334, 3333, and 3333.

### Payer

- The payer is a membership on the same Qattah.
- The payer may also have a share of the expense. That is the normal case.
- If the payer is a pending invitee, the amount is recorded as paid by them, and their balance changes after the expense is approved.

## 6. Approval rules

- Voters = `active` memberships at vote time.
- The expense creator's vote is stored as `approved` on the current version.
- A `pending` invitee is not a voter.
- If a new member becomes `active` while the expense is still `pending_approval`, that member must vote before final approval.
- If a membership is rejected or expired, their vote is not required, and their share is removed from pending expenses. Expense status and votes stay unchanged. The rejected or expired membership row stays in the table. If remaining full members have already all approved after that leave, the expense stays `pending_approval` until a remaining member votes or the creator edits.
- Final approval happens on create, on edit, or on a later vote when the count of `approved` votes on the current version equals the current full-member count, and no vote is `rejected`.
- An edit keeps the current payer when `paidByMembershipId` is omitted. A payer that is `rejected` or `expired` is invalid.

## 7. Share transfer after registration

When a user confirms an email, the API looks up every membership where:

- `email` equals the account email
- `status = pending`
- `user_id` is empty or already bound to the same user

For each matching membership:

1. `user_id` is stored on the membership
2. The membership becomes `active`
3. The related invitation becomes `accepted`
4. `ExpenseShare.membership_id` stays the same, so shares transfer automatically because the membership itself is now bound to the account

This is intentional: a share is bound to a membership, and after registration that membership moves from pending to a real account. Amounts are not copied. They stay on the same membership.

Email confirmation skips a membership whose related invitation is still `pending` and past `expires_at`. Those rows stay pending until a later expiry write.

## 8. Balance calculation

For each membership on the Qattah, including `rejected` and `expired` rows, using `approved` expenses only:

```text
paid = sum of amount_piasters for expenses where paid_by_membership_id = membership
owed = sum of amount_piasters for that membership's shares
balance = paid - owed
```

- `balance > 0`: the person paid more than their share
- `balance < 0`: the person owes money
- `balance = 0`: settled on this ledger

The sum of every membership balance on a Qattah must equal zero. Qattah detail returns balances for current `active` and `pending` memberships only. Rejected and expired memberships stay omitted from detail. Their approved paid amounts and shares still count in the calculation. Qattah list `myBalance` is the caller's `active` membership balance. A membership with no approved expenses has balance `0`. Pending and rejected expenses do not enter the calculation. Balances are calculated on read.

## 9. Concurrency rules

- Expense edit and expense vote run inside one database transaction.
- Invitation acceptance and account binding run inside one transaction.
- Invitation creation checks inside the transaction that no active or pending membership exists for the same email.
- Amounts are integers. API request amounts are decimal strings with two places. The server converts them to piasters.
