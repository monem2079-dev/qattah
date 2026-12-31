# 07 — Implementation plan

## 1. Plan goal

Turn the Qattah design into a working API in short phases. Each phase delivers endpoints that can be exercised with HTTP tests. No frontend work is included.

## 2. Phases

### Phase 1 — Foundation and accounts

- Project setup and database
- Register, confirm email, login, logout
- Resend confirmation
- Password reset
- Protect private endpoints with JWT

**Acceptance:** a new user registers, confirms email, logs in, receives a JWT, and logs out. An unverified account cannot log in. There is no sessions table.

### Phase 2 — Qattah and invitations

- Create a Qattah and list the caller's Qattahs
- Invite an email with no account
- Invite an existing user, with accept and reject
- Bind pending invitations after registration and confirmation
- Invitation expiry, including the daily cleanup job

**Acceptance:** a Qattah owner can invite both cases. An existing user can accept or reject. A new person registers with the invited email and then sees the Qattah. An expired invitation token cannot join a user.

### Phase 3 — Expenses and splits

- Add an expense
- Manual split
- Equal split with remainder piasters
- Preview endpoint
- Return shares for full members and pending invitees

**Acceptance:** a 100 EGP expense splits correctly in both modes, and the shares still sum to the original amount.

### Phase 4 — Approval and balances

- Member votes
- Final approval or rejection
- Edit a pending or rejected expense
- Calculate balances from approved expenses only
- Share transfer after invitee registration

**Acceptance:** a pending expense does not change balances. After every full member accepts, balances update. After a pending invitee registers, their shares appear on that account.

### Phase 5 — Hardening

- Stable error codes and validation details
- Rate limits
- Client email retry and logging
- Automated tests for the critical flows

**Acceptance:** the critical API tests and the end-to-end example in the API flows document can be completed through HTTP. Prisma may set an invitation `expires_at` in the past, because the API has no clock control, and may delete rows after a test. Product actions are not seeded through Prisma.

## 3. Critical API tests

1. Register, confirm, login, logout. Login returns a JWT.
2. Create a Qattah and invite an existing user who accepts.
3. Invite an existing user who rejects, and the Qattah stays unchanged.
4. Invite a new email, assign a share, register that email, and see the share on the new account.
5. Equal-split an amount that does not divide evenly across participants.
6. Reject a manual split whose shares do not sum to the amount.
7. Approve an expense after every full member accepts, and see balances change.
8. Reject an expense from one member, and keep balances unchanged.
9. A new member joins while an expense is still pending, so approval waits for that member.
10. A non-member tries to read a Qattah and receives not found.
11. Login before email confirmation is rejected.
12. An expired invitation token cannot join a user.

The end-to-end example in the API flows document is also an acceptance flow: Ahmed registers and creates `Maadi apartment`, Sara accepts, Mona is invited before she has an account, a 300 EGP equal expense is approved by the current full members, Mona registers and sees her share, then Ahmed rejects Mona's later manual expense and balances stay unchanged.

## 4. Suggested build order in code

1. Data model and migrations
2. Auth, tokens, and email
3. Qattah and membership
4. Invitations and binding after registration
5. Expenses and splits
6. Votes and balances
7. Error contract, rate limits, and tests

## 5. Definition of done for the first release

The first release is done when:

- Every `Must` requirement in the functional requirements document is met
- The critical API tests pass
- The end-to-end example in the API flows document passes
- Balances stay consistent after approval, rejection, and registration
- Core emails send in the test environment
- The API contract in this PRD set matches the implemented endpoints
- No frontend is required to exercise the first-release flows

## 6. Closed decisions

These questions were reviewed and closed before implementation:

1. Any full member can invite people, not only the owner.
2. The expense creator is auto-approved.
3. An approved expense is locked and cannot be edited.
4. Settlement between members is deferred. The first release returns balances only.
5. The currency is EGP only.
6. JWT lifetime is 7 days. The API contract uses `expiresIn: 604800`.
