# 03 — Functional requirements

Every requirement here is testable through the API. Priority `Must` means it belongs in the first release.

## Account and authentication

| ID | Requirement | Priority |
| --- | --- | --- |
| AUTH-01 | A guest client can register with email, password, and password confirmation. | Must |
| AUTH-02 | Email is normalized to lowercase before storage and comparison. | Must |
| AUTH-03 | One email cannot register more than one account. | Must |
| AUTH-04 | Password is at least 8 characters and contains a letter and a number. | Must |
| AUTH-05 | After registration the account is `pending_verification`, and the API sends a confirmation email. | Must |
| AUTH-06 | The confirmation token is valid for 24 hours and can be used once. | Must |
| AUTH-07 | A client can request a new confirmation email. | Must |
| AUTH-08 | A `pending_verification` account cannot log in successfully. | Must |
| AUTH-09 | After confirmation the account becomes `active` and can log in. | Must |
| AUTH-10 | Login uses email and password and returns a JWT. | Must |
| AUTH-11 | Protected endpoints reject a missing, invalid, or expired JWT. | Must |
| AUTH-12 | Logout is completed by the client discarding the JWT. The server does not store login sessions. | Must |
| AUTH-13 | There is no refresh-token table and no sessions table. | Must |
| AUTH-14 | A client can request a password reset by email and set a new password with the reset token. | Must |
| AUTH-15 | Login failure does not distinguish a wrong email from a wrong password. | Must |

## Qattah

| ID | Requirement | Priority |
| --- | --- | --- |
| QATTAH-01 | A verified user can create a Qattah with a required name and an optional description. | Must |
| QATTAH-02 | The Qattah creator is added automatically as owner and full member. | Must |
| QATTAH-03 | A user can list the Qattahs where they are a full member. | Must |
| QATTAH-04 | Qattah detail returns active and pending members, including pending invitations as pending members, and balances. | Must |
| QATTAH-05 | A caller who is not a full member cannot read Qattah detail, expenses, or balances. | Must |
| QATTAH-06 | Qattah name is trimmed, then must be 2 to 80 characters. | Must |

## Invitations

| ID | Requirement | Priority |
| --- | --- | --- |
| INV-01 | A full member can invite a person by email. | Must |
| INV-02 | The API rejects an invitation for an email that is already a full member or already has a pending invitation on the same Qattah that is not past its lifetime. If the existing pending invitation is past its lifetime, the API expires that invitation and membership, then creates the new invitation. | Must |
| INV-03 | The API rejects a user inviting their own email. | Must |
| INV-04 | If the email has no completed account, the API sends an invitation email with a registration token. | Must |
| INV-05 | If the email belongs to an `active` account, the invitation is listable by that user, and an email is also sent. | Must |
| INV-06 | An existing user can accept or reject the invitation. | Must |
| INV-07 | Acceptance turns the invitee into a full member. | Must |
| INV-08 | Rejection closes the invitation and marks the membership rejected. The membership row stays in the table. | Must |
| INV-09 | After registration and confirmation of an email with a pending invitation, the invitation is accepted automatically and the membership is bound to the account. | Must |
| INV-10 | Shares stored on the pending membership belong to the user after binding. | Must |
| INV-11 | An invitation expires after 14 days if it stays pending. Expiry sets the invitation and membership to `expired`, deletes that membership's shares on expenses that are still pending approval, leaves approved shares, expense status, and votes unchanged, keeps the membership row, and leaves `responded_at` empty. | Must |
| INV-12 | Accept or reject of an expired or rejected invitation returns a clear error and does not join the user. Accept or reject of a still-pending invitation that is past its lifetime marks it expired, then returns that error. Inspect of a known token returns the current status and does not join the user. Inspect of a still-pending invitation that is past its lifetime marks it expired, then returns status `expired`. | Must |
| INV-13 | An account that is still `pending_verification` is treated as incomplete: the invitation stays pending until confirmation. | Must |
| INV-14 | A client can inspect an invitation token without logging in, and the response includes Qattah name, inviter, email, kind, and status. | Must |

## Expenses and splits

| ID | Requirement | Priority |
| --- | --- | --- |
| EXP-01 | A full member can add an expense on the Qattah. | Must |
| EXP-02 | An expense has a description, an amount greater than zero, a date, and a payer. | Must |
| EXP-03 | The payer must be a full member or a pending invitee on the same Qattah. The default is the expense creator. | Must |
| EXP-04 | The expense creator chooses a manual split or an equal split. | Must |
| EXP-05 | A manual split requires a share for each included participant, and the shares must sum to the expense amount. | Must |
| EXP-06 | A manual share may be zero and cannot be negative. | Must |
| EXP-07 | An equal split includes every full member and every pending invitee at expense creation time, and again at edit time. | Must |
| EXP-08 | Remainder piasters in an equal split are distributed one piaster at a time in a stable participant order. | Must |
| EXP-09 | A new expense starts as `pending_approval`. | Must |
| EXP-10 | The creator's approval is recorded automatically. | Must |
| EXP-11 | Every full member can accept or reject a pending expense. | Must |
| EXP-12 | A member votes once on the same expense version. | Must |
| EXP-13 | An expense becomes `approved` when every full member accepts it. | Must |
| EXP-14 | An expense becomes `rejected` if any full member rejects it. | Must |
| EXP-15 | A rejected or pending expense does not enter balances. | Must |
| EXP-16 | The expense creator can edit a pending or rejected expense. The edit resets votes and starts a new approval round. | Must |
| EXP-17 | A pending invitee cannot vote on an expense. | Must |
| EXP-18 | If a pending invitee joins while the Qattah has a still-pending expense, the new member is added to the voters for that expense. | Must |
| EXP-19 | The API can preview an equal split without storing an expense. | Must |

## Balances

| ID | Requirement | Priority |
| --- | --- | --- |
| BAL-01 | The API calculates each full member and pending invitee balance from approved expenses only. | Must |
| BAL-02 | A person's balance = total paid − total shares. | Must |
| BAL-03 | The sum of every membership balance on a Qattah, including rejected and expired memberships, equals zero after every approved expense. | Must |
| BAL-04 | Qattah detail returns the balance next to each current active and pending participant. Qattah list `myBalance` is the caller's active membership balance. | Must |

## Email

| ID | Requirement | Priority |
| --- | --- | --- |
| MAIL-01 | The registration confirmation email contains a verification token. | Must |
| MAIL-02 | The invitation email for a person with no account asks them to register in order to join the Qattah, and includes the invitation token. | Must |
| MAIL-03 | The invitation email for an existing user tells them they have an invitation they can accept or reject. | Must |
| MAIL-04 | The password-reset email contains a time-limited token. | Must |
| MAIL-05 | Email send failure is logged, and the client can retry confirmation email and invitation email. | Must |
