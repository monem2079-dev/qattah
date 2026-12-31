# 01 — Product overview

## 1. Idea

Qattah is a backend API that lets a group of people track shared money on one ledger, also called a **Qattah**.

A client registers with email and password. After email confirmation, the user can log in. An authenticated client can create a Qattah, invite people, and add expenses. Each expense is split across Qattah participants, and each full member reviews the expense and accepts or rejects it.

A Qattah is a standing ledger: it is created once, people stay on it, and expenses are added over time. It is not tied to a single outing or a single day.

This project implements the API only. Screens, mobile apps, and browser pages are outside this repository.

## 2. Problem

When a group spends money together, the accounting gets messy quickly:

- Who paid?
- Who shares the amount?
- Is the split equal, or does each person owe a different amount?
- Where does a share go if the invited person has not registered yet?
- Should an expense count before the other members agree?

Qattah puts this in one API: membership, invitations, expenses, splits, and member approval.

## 3. Goals

- Secure registration and login with email and password, with email confirmation before the account can be used.
- Create a Qattah and invite members by email.
- Handle two invitation cases: a person with no account, and a person who already has an account.
- Add an expense and split it manually or equally.
- Let every full member accept or reject each expense.
- Return each participant's balance after approved expenses.
- Attach amounts that were assigned to a pending invitation to the person's account after registration.

## 4. Actors

| Role | Description |
| --- | --- |
| Guest client | Unauthenticated caller. Can register, log in, confirm email, reset a password, or inspect an invitation token. |
| Unverified user | Registered, email not confirmed. Cannot log in. |
| Verified user | Confirmed email and logged in. Can create a Qattah and work with invitations and expenses. |
| Qattah owner | The user who created the Qattah. A member of it, and able to invite people. |
| Qattah member | A person who accepted an invitation, or who was attached after registration. Can see expenses and accept or reject them. |
| Pending invitee | An invited email that has not joined yet. Shares can be assigned before full membership. |
| API client | Any consumer of the HTTP API. This project does not ship a client UI. |

## 5. Scope of the first release

In scope:

- Registration with email and password
- Registration confirmation email
- Login with email and password after confirmation
- Bearer-token authentication
- Create a Qattah
- Invite by email
- Invite a person with no account, including a registration token in email
- Invite an existing user, with accept or reject
- Add an expense on a Qattah
- Manual split
- Equal split
- Accept or reject an expense by each full member
- Participant balances after approved expenses
- Move pending-invitation shares onto the account after registration
- Password reset by email

Out of scope for the first release, recorded so the design can absorb them later:

- Frontend, web pages, or mobile apps
- Settling debts with an actual payment between members
- Multiple currencies inside the same Qattah
- Push notifications
- Receipt image upload
- Subgroups inside a Qattah
- Google or Apple login
- Admin dashboard

## 6. Terms

| Term | Meaning |
| --- | --- |
| Qattah | The shared ledger that stores members and expenses. |
| Member | A user who joined the Qattah and can act on its expenses. |
| Invitation | A join request sent to a specific email. |
| Pending invitee | The invitation recipient before full membership. |
| Expense | An amount that was spent, with a payer and a split across participants. |
| Manual split | The expense creator sets each person's share as an amount. |
| Equal split | The amount is divided across current Qattah participants. |
| Expense approval | Each full member's decision: accept or reject. |
| Balance | Net amount a participant paid minus the shares assigned to them. |
| JWT | Bearer token returned by login and required on protected endpoints. |

## 7. Design decisions

These decisions are closed for the first release:

1. **Delivery surface:** JSON REST API only. No frontend is built in this project.
2. **API language:** English field names, error codes, and messages.
3. **Currency:** Egyptian Pound only in the first release. Amounts are stored as integer piasters.
4. **Who can add an expense:** any full member of the Qattah, not only the owner.
5. **Who paid:** defaults to the member who recorded the expense. The client can set another participant as payer.
6. **Who is included in an equal split:** every full member and every pending invitee still on the Qattah.
7. **Creator approval:** recorded automatically, because that member added the expense.
8. **Invitee with no account:** cannot vote on an expense before registering and joining. The share is stored, and the expense waits for current full members.
9. **Existing user after invitation:** stays pending until they accept. After acceptance they can vote on expenses that are still pending.
10. **Expense rejection:** if one full member rejects, the expense closes as rejected and does not affect balances.
11. **Email confirmation:** required before login. An invitation token does not skip confirmation.
12. **Invitation lifetime:** 14 days, then it expires if it was not accepted.
13. **Password reset:** included as part of account management.
14. **Authentication style:** login returns a JWT. Protected endpoints require `Authorization: Bearer <jwt>`. There is no sessions table.
15. **Who can invite:** any full member, not only the owner.
16. **Approved expenses:** locked after approval.
17. **Settlement:** deferred. The first release returns balances only.
18. **JWT lifetime:** 7 days.

## 8. Product principles

- The account starts from email: registration, confirmation, login, and invitation all bind to the same email.
- An invitation does not lose shares: any amount assigned to an email before registration reaches that person after registration.
- An expense does not affect balances before member approval.
- A split must close on the original amount, with no surplus and no shortfall.
- Every step has a clear state: pending, accepted, rejected, expired.
- The API is the source of truth. Clients may preview a split, but the server calculates and validates the stored result.
