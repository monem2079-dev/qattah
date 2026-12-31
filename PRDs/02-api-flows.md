# 02 — API flows

These flows describe the backend behavior. A client drives them with HTTP calls. This project does not include screens.

## 1. Registration and email confirmation

**Goal:** a guest creates an account and can log in after confirmation.

1. The client calls `POST /api/auth/register` with email, password, and password confirmation.
2. The API checks that the email is unused and that the password meets the rules.
3. The API creates the account with status `pending_verification`.
4. The API sends a confirmation email that contains a verification token.
5. The client calls `POST /api/auth/verify-email` with that token.
6. The API activates the account and sets status to `active`.
7. The client calls `POST /api/auth/login`.

**If the email has a pending invitation:** after confirmation, the API attaches pending invitations for that email to the new account. Details are in the invitation flow for a person with no account.

**Expected failures:**

- Email already used: a clear error, without extra account-existence detail beyond what registration requires.
- Weak password or mismatched confirmation: registration does not complete.
- Expired or already used confirmation token: the client requests a new token with `POST /api/auth/resend-verification`.

## 2. Login

**Goal:** a user with an account obtains tokens.

1. The client calls `POST /api/auth/login` with email and password.
2. If the credentials are valid and the account is `active`, the API returns a JWT and the user profile.
3. If the password matches and the account is still `pending_verification`, login is rejected with `EMAIL_NOT_VERIFIED`.
4. If the email is unknown or the password is wrong, the API returns a generic invalid-credentials error.

Protected calls send `Authorization: Bearer <jwt>`. `GET /api/auth/me` returns the current user. `POST /api/auth/logout` requires a valid JWT and acknowledges that the client will discard it.

## 2.1 Password reset

**Goal:** a user who cannot sign in sets a new password through email.

1. The client calls `POST /api/auth/forgot-password` with the account email.
2. If the email belongs to an `active` account, the API stores a reset token that expires in 1 hour and sends the raw token by email.
3. If the email is unknown or the account is still `pending_verification`, the API returns the same generic `200` and sends nothing.
4. The client calls `POST /api/auth/reset-password` with the token, the new password, and password confirmation.
5. The API stores the new password hash and consumes the token.
6. The client calls `POST /api/auth/login` with the new password.

**Expected failures:**

- Invalid forgot-password or reset-password body: the request does not complete.
- Unknown, used, or expired reset token: the password does not change.

## 3. Create a Qattah ledger

**Goal:** a verified user creates a new ledger.

1. The authenticated client calls `POST /api/qattahs` with a name and an optional description.
2. The API creates the Qattah and adds the creator as owner and first full member.
3. The client can then invite people or add an expense.

A Qattah can start with one member. Invitation is not required for creation. An equal split with one participant assigns the full amount to that participant.

## 4. Invite a person with no account

**Goal:** add a person to the Qattah even if they have not registered.

1. A full member calls `POST /api/qattahs/:qattahId/invitations` with the person's email.
2. The API lowercases the email and finds that the email has no completed account. An account that is still `pending_verification` is not a completed account.
3. The API creates an invitation with status `pending` and a pending membership bound to the email.
4. The API sends an invitation email containing:
   - Qattah name
   - Inviter identity
   - Invitation token
5. Until the person registers, members can assign expense shares to the pending membership.
6. The person registers with the same email and confirms the email.
7. After confirmation:
   - The account becomes active
   - The invitation closes as `accepted`
   - The pending membership becomes a full membership bound to the user
   - Every share that sat on the pending membership now belongs to that account
8. After login, `GET /api/qattahs` includes the Qattah, and the previously assigned amounts appear on that user.

**If the person registers without using the invitation token:** as long as they register and confirm the same email, the API attaches pending invitations for that email automatically, and shares move the same way.

**If the invitation expires before registration:** the pending membership closes. Shares on expenses that are still unapproved are removed from the split, and the expense creator updates the split. Expense status and votes stay unchanged. Expenses approved before expiry stay in history. The expired membership does not attach to an account. Email confirmation skips a still-pending invitation that is past its lifetime and leaves those rows for later expiry.

## 5. Invite an existing user

**Goal:** add a person who already has an account.

1. A full member calls `POST /api/qattahs/:qattahId/invitations` with the user's email.
2. The API lowercases the email and finds an `active` account with that email.
3. The API creates a `pending` invitation and a pending membership bound to the user.
4. The API sends an email. The invited user can also list the invitation with `GET /api/invitations`.
5. The invited user chooses:
   - **Accept:** `POST /api/invitations/:invitationId/accept`. Membership becomes full, and the user can read the Qattah and its expenses.
   - **Reject:** `POST /api/invitations/:invitationId/reject`. The invitation closes as `rejected`, and the membership is marked `rejected`. The membership row stays in the table.
6. Before acceptance, the invited user cannot vote on expenses. After acceptance, they vote on expenses that are still pending.

**If they reject and pending expenses already have shares for them:** those shares are removed. Expense status and votes stay unchanged. The expense creator can edit the split before members finish voting.

**If they reject and approved expenses already have shares for them:** this does not happen in the current design. An expense is approved only after current full members accept it, and a pending invitee is not yet a full member. A pending expense waits or is edited.

## 6. Add and split an expense

**Goal:** record an amount spent on the Qattah.

1. A full member calls `POST /api/qattahs/:qattahId/expenses` with description, amount, and date. The payer defaults to the caller.
2. The client chooses the split method:
   - **Manual:** send a `shares` array. A membership omitted from that array gets a zero share. The API stores a share for every current full member and pending invitee, including zeros.
   - **Equal:** omit shares. The API divides the amount across every full member and pending invitee.
3. The API checks that the shares sum to the expense amount.
4. The expense is stored as `pending_approval`.
5. The creator's approval is recorded automatically.
6. If the creator is the only current full member, the expense becomes `approved` immediately.
7. Other full members can accept or reject a still-pending expense.
8. A full member can list Qattah expenses with `GET /api/qattahs/:qattahId/expenses` and read one expense with `GET /api/expenses/:expenseId`.

A client may call `POST /api/qattahs/:qattahId/expenses/preview` to see equal-split shares before creating the expense. Preview does not store anything. Create still recalculates on the server. Create uses current membership status and does not expire a past-due pending invitation.

## 7. Member approval of an expense

**Goal:** an expense affects balances only after members review it.

1. Every full member except the creator can accept or reject a pending expense. The creator already has an automatic approved vote. A second vote from the same member on the current version returns `ALREADY_VOTED`.
2. While any current full member has not voted, the expense stays `pending_approval`.
3. If every current full member accepts, the expense becomes `approved` and enters balances.
4. If any full member rejects, the expense becomes `rejected` and stays out of balances.
5. The expense creator can edit a rejected or pending expense with `PATCH /api/expenses/:expenseId`. The edit uses the same full body as create. The split uses current full members and pending invitees. If `paidByMembershipId` is omitted, the current payer stays. After the edit, the version increments, old votes stay stored and no longer count, shares are replaced, a new creator approval is written, and voting starts again. If the creator is the only current full member, the expense becomes `approved` immediately. Edit uses current membership status and does not expire a past-due pending invitation.

A pending invitee does not vote. After they join, if the expense is still pending, they are added to the voter list. Join does not write a vote. Each later vote recounts current full members, so a newly joined member blocks approval until they vote. Invitation reject or expiry leaves expense status unchanged. If remaining full members have already all approved after that leave, the expense stays pending until a remaining member votes or the creator edits.

## 8. Read balances

**Goal:** every member can see their position after approved expenses.

1. A full member calls `GET /api/qattahs` or `GET /api/qattahs/:qattahId`.
2. The API calculates for each membership on the Qattah, including rejected and expired rows:
   - Total paid on approved expenses
   - Total shares owed on approved expenses
   - Net = paid − shares
3. A positive balance means the person paid more than their share.
4. A negative balance means the person owes money on the Qattah.
5. Pending and rejected expenses appear in the expense list and do not affect balances.
6. List `myBalance` is the caller's active membership balance on that Qattah. Detail returns a balance next to each current `active` and `pending` member. Rejected and expired memberships stay omitted from detail. Their approved amounts still count in the stored calculation, so the sum of every membership balance on the Qattah equals zero.
7. A membership with no approved-expense balance returns `"0.00"`. Balances are calculated on read from current approved expenses.

## 9. End-to-end example

1. Ahmed registers, confirms email, and logs in.
2. Ahmed creates a Qattah named `Maadi apartment`.
3. Ahmed invites Sara. Sara already has an account. Sara accepts and joins.
4. Ahmed invites `mona@example.com`. Mona has no account yet. She receives an invitation email.
5. Ahmed adds a 300 EGP expense, equal split: 100 on Ahmed, 100 on Sara, 100 on pending Mona.
6. Sara accepts the expense. Ahmed is auto-approved. The expense is approved because the current full members are Ahmed and Sara.
7. Mona registers with the invited email and confirms it. The 100 EGP share is now on her account, and the Qattah appears in her list.
8. Mona adds a 90 EGP manual expense: 40 on herself, 30 on Ahmed, 20 on Sara.
9. Ahmed rejects the expense. The expense closes as rejected and does not change balances.
