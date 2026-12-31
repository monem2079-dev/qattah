import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { PrismaUnitOfWork } from '../prisma/prisma-unit-of-work.js';
import { EmailTokenRepository } from './email-token.repository.js';
import { ExpenseRepository } from './expense.repository.js';
import { ExpenseShareRepository } from './expense-share.repository.js';
import { ExpenseVoteRepository } from './expense-vote.repository.js';
import { InvitationRepository } from './invitation.repository.js';
import { MembershipRepository } from './membership.repository.js';
import { QattahRepository } from './qattah.repository.js';
import { UserRepository } from './user.repository.js';

describe('Repositories', () => {
  let moduleFixture: TestingModule;
  let users: UserRepository;
  let emailTokens: EmailTokenRepository;
  let qattahs: QattahRepository;
  let memberships: MembershipRepository;
  let invitations: InvitationRepository;
  let expenses: ExpenseRepository;
  let expenseShares: ExpenseShareRepository;
  let expenseVotes: ExpenseVoteRepository;
  let unitOfWork: PrismaUnitOfWork;

  const created = {
    voteIds: [] as string[],
    shareIds: [] as string[],
    expenseIds: [] as string[],
    invitationIds: [] as string[],
    membershipIds: [] as string[],
    qattahIds: [] as string[],
    emailTokenIds: [] as string[],
    userIds: [] as string[],
  };

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    await moduleFixture.init();

    users = moduleFixture.get(UserRepository);
    emailTokens = moduleFixture.get(EmailTokenRepository);
    qattahs = moduleFixture.get(QattahRepository);
    memberships = moduleFixture.get(MembershipRepository);
    invitations = moduleFixture.get(InvitationRepository);
    expenses = moduleFixture.get(ExpenseRepository);
    expenseShares = moduleFixture.get(ExpenseShareRepository);
    expenseVotes = moduleFixture.get(ExpenseVoteRepository);
    unitOfWork = moduleFixture.get(PrismaUnitOfWork);
  });

  afterEach(async () => {
    for (const id of created.voteIds) {
      await expenseVotes.delete(id).catch(() => undefined);
    }
    for (const id of created.shareIds) {
      await expenseShares.delete(id).catch(() => undefined);
    }
    for (const id of created.expenseIds) {
      await expenses.delete(id).catch(() => undefined);
    }
    for (const id of created.invitationIds) {
      await invitations.delete(id).catch(() => undefined);
    }
    for (const id of created.membershipIds) {
      await memberships.delete(id).catch(() => undefined);
    }
    for (const id of created.qattahIds) {
      await qattahs.delete(id).catch(() => undefined);
    }
    for (const id of created.emailTokenIds) {
      await emailTokens.delete(id).catch(() => undefined);
    }
    for (const id of created.userIds) {
      await users.delete(id).catch(() => undefined);
    }

    created.voteIds = [];
    created.shareIds = [];
    created.expenseIds = [];
    created.invitationIds = [];
    created.membershipIds = [];
    created.qattahIds = [];
    created.emailTokenIds = [];
    created.userIds = [];
  });

  afterAll(async () => {
    await moduleFixture.close();
  });

  it('creates, finds, updates, and deletes rows through Prisma', async () => {
    const suffix = randomUUID();
    const owner = await users.create({
      email: `owner-${suffix}@example.com`,
      passwordHash: 'hash',
    });
    created.userIds.push(owner.id);

    const foundOwner = await users.findById(owner.id);
    expect(foundOwner?.email).toBe(owner.email);
    expect((await users.findByEmail(owner.email))?.id).toBe(owner.id);

    const updatedOwner = await users.update(owner.id, { name: 'Owner' });
    expect(updatedOwner.name).toBe('Owner');

    const emailToken = await emailTokens.create({
      userId: owner.id,
      type: 'email_verification',
      tokenHash: `token-${suffix}`,
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });
    created.emailTokenIds.push(emailToken.id);
    expect((await emailTokens.findById(emailToken.id))?.tokenHash).toBe(
      emailToken.tokenHash,
    );
    expect(
      (await emailTokens.findByTokenHash(emailToken.tokenHash))?.id,
    ).toBe(emailToken.id);
    expect(
      (await emailTokens.findUnusedVerificationByUserId(owner.id)).map(
        (row) => row.id,
      ),
    ).toContain(emailToken.id);
    const usedToken = await emailTokens.update(emailToken.id, {
      usedAt: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(usedToken.usedAt).not.toBeNull();

    const resetToken = await emailTokens.create({
      userId: owner.id,
      type: 'password_reset',
      tokenHash: `reset-${suffix}`,
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });
    created.emailTokenIds.push(resetToken.id);
    expect(
      (await emailTokens.findUnusedPasswordResetByUserId(owner.id)).map(
        (row) => row.id,
      ),
    ).toContain(resetToken.id);

    const qattah = await qattahs.create({
      name: 'Maadi apartment',
      ownerId: owner.id,
    });
    created.qattahIds.push(qattah.id);
    expect((await qattahs.findById(qattah.id))?.name).toBe('Maadi apartment');
    const renamed = await qattahs.update(qattah.id, { name: 'Zamalek flat' });
    expect(renamed.name).toBe('Zamalek flat');

    const ownerMembership = await memberships.create({
      qattahId: qattah.id,
      userId: owner.id,
      email: owner.email,
      role: 'owner',
      status: 'active',
    });
    created.membershipIds.push(ownerMembership.id);

    const invitee = await users.create({
      email: `invitee-${suffix}@example.com`,
      passwordHash: 'hash',
    });
    created.userIds.push(invitee.id);

    const pendingMembership = await memberships.create({
      qattahId: qattah.id,
      userId: invitee.id,
      email: invitee.email,
      role: 'member',
      status: 'pending',
      invitedBy: owner.id,
    });
    created.membershipIds.push(pendingMembership.id);
    expect((await memberships.findById(pendingMembership.id))?.status).toBe(
      'pending',
    );
    expect(
      (await memberships.findPendingByEmail(invitee.email)).map((row) => row.id),
    ).toContain(pendingMembership.id);
    expect(
      (await memberships.findActiveByUserId(owner.id)).map((row) => row.id),
    ).toContain(ownerMembership.id);
    expect(
      (await memberships.findActiveByQattahIdAndUserId(qattah.id, owner.id))
        ?.id,
    ).toBe(ownerMembership.id);
    expect(
      (await memberships.findByQattahId(qattah.id)).map((row) => row.id),
    ).toEqual(
      expect.arrayContaining([ownerMembership.id, pendingMembership.id]),
    );
    expect(
      (await memberships.findOpenByQattahIdOrdered(qattah.id)).map(
        (row) => row.id,
      ),
    ).toEqual([ownerMembership.id, pendingMembership.id]);
    expect(
      (await memberships.findOpenByQattahIdAndEmail(qattah.id, invitee.email))
        ?.id,
    ).toBe(pendingMembership.id);
    expect((await qattahs.findByIds([qattah.id])).map((row) => row.id)).toEqual([
      qattah.id,
    ]);
    const activated = await memberships.update(pendingMembership.id, {
      status: 'active',
    });
    expect(activated.status).toBe('active');

    const invitation = await invitations.create({
      membershipId: pendingMembership.id,
      qattahId: qattah.id,
      email: invitee.email,
      invitedBy: owner.id,
      tokenHash: `invite-${suffix}`,
      expiresAt: new Date('2027-01-14T00:00:00.000Z'),
    });
    created.invitationIds.push(invitation.id);
    expect((await invitations.findById(invitation.id))?.status).toBe('pending');
    expect(
      (await invitations.findByMembershipId(pendingMembership.id))?.id,
    ).toBe(invitation.id);
    expect(
      (
        await invitations.findPendingByQattahIdAndEmail(
          qattah.id,
          invitee.email,
        )
      )?.id,
    ).toBe(invitation.id);
    expect(
      (await invitations.findByTokenHash(invitation.tokenHash))?.id,
    ).toBe(invitation.id);
    expect(
      (await invitations.findPendingByMembershipUserId(invitee.id)).map(
        (row) => row.id,
      ),
    ).toContain(invitation.id);
    await invitations.update(invitation.id, {
      expiresAt: new Date('2020-01-01T00:00:00.000Z'),
    });
    expect(
      (
        await invitations.findPendingPastExpiresAt(
          new Date('2020-01-02T00:00:00.000Z'),
        )
      ).map((row) => row.id),
    ).toContain(invitation.id);
    await invitations.update(invitation.id, {
      expiresAt: new Date('2027-01-14T00:00:00.000Z'),
    });
    const accepted = await invitations.update(invitation.id, {
      status: 'accepted',
    });
    expect(accepted.status).toBe('accepted');

    const expense = await expenses.create({
      qattahId: qattah.id,
      createdBy: owner.id,
      paidByMembershipId: ownerMembership.id,
      description: 'Dinner',
      amountPiasters: 10000,
      expenseDate: new Date('2026-12-31'),
      splitType: 'equal',
    });
    created.expenseIds.push(expense.id);
    expect((await expenses.findById(expense.id))?.amountPiasters).toBe(10000);
    expect(
      (await expenses.findByQattahIdOrdered(qattah.id)).map((row) => row.id),
    ).toEqual([expense.id]);
    expect(await expenses.countPendingApprovalByQattahId(qattah.id)).toBe(1);
    expect(await expenses.findApprovedByQattahId(qattah.id)).toEqual([]);
    const locked = await unitOfWork.runInTransaction(async (tx) => {
      await expenses.lockById(expense.id, tx);
      return expenses.findById(expense.id, tx);
    });
    expect(locked?.id).toBe(expense.id);
    const edited = await expenses.update(expense.id, {
      description: 'Lunch',
    });
    expect(edited.description).toBe('Lunch');

    const share = await expenseShares.create({
      expenseId: expense.id,
      membershipId: ownerMembership.id,
      amountPiasters: 10000,
    });
    created.shareIds.push(share.id);
    expect((await expenseShares.findById(share.id))?.amountPiasters).toBe(10000);
    expect(
      (await expenseShares.findByMembershipId(ownerMembership.id)).map(
        (row) => row.id,
      ),
    ).toContain(share.id);
    expect(
      (await expenseShares.findByExpenseId(expense.id)).map((row) => row.id),
    ).toContain(share.id);
    expect(
      (await expenseShares.findByExpenseIds([expense.id])).map((row) => row.id),
    ).toContain(share.id);
    expect(await expenseShares.findByExpenseIds([])).toEqual([]);
    const updatedShare = await expenseShares.update(share.id, {
      amountPiasters: 9000,
    });
    expect(updatedShare.amountPiasters).toBe(9000);
    await expenseShares.deleteByExpenseId(expense.id);
    expect(await expenseShares.findByExpenseId(expense.id)).toEqual([]);
    const replacementShare = await expenseShares.create({
      expenseId: expense.id,
      membershipId: ownerMembership.id,
      amountPiasters: 9000,
    });
    created.shareIds = [replacementShare.id];

    const vote = await expenseVotes.create({
      expenseId: expense.id,
      membershipId: ownerMembership.id,
      expenseVersion: 1,
      decision: 'approved',
    });
    created.voteIds.push(vote.id);
    expect((await expenseVotes.findById(vote.id))?.decision).toBe('approved');
    expect(
      (await expenseVotes.findByExpenseIdAndVersion(expense.id, 1)).map(
        (row) => row.id,
      ),
    ).toContain(vote.id);
    const updatedVote = await expenseVotes.update(vote.id, {
      decision: 'rejected',
    });
    expect(updatedVote.decision).toBe('rejected');

    await expenseVotes.delete(vote.id);
    created.voteIds = [];
    expect(await expenseVotes.findById(vote.id)).toBeNull();

    await expenseShares.delete(replacementShare.id);
    created.shareIds = [];
    expect(await expenseShares.findById(replacementShare.id)).toBeNull();

    await expenses.delete(expense.id);
    created.expenseIds = [];
    expect(await expenses.findById(expense.id)).toBeNull();

    await invitations.delete(invitation.id);
    created.invitationIds = [];
    expect(await invitations.findById(invitation.id)).toBeNull();

    await memberships.delete(pendingMembership.id);
    await memberships.delete(ownerMembership.id);
    created.membershipIds = [];
    expect(await memberships.findById(ownerMembership.id)).toBeNull();

    await qattahs.delete(qattah.id);
    created.qattahIds = [];
    expect(await qattahs.findById(qattah.id)).toBeNull();

    await emailTokens.delete(emailToken.id);
    created.emailTokenIds = [];
    expect(await emailTokens.findById(emailToken.id)).toBeNull();

    await users.delete(invitee.id);
    await users.delete(owner.id);
    created.userIds = [];
    expect(await users.findById(owner.id)).toBeNull();
  });

  it('lets repositories participate in a unit-of-work transaction', async () => {
    const suffix = randomUUID();
    const email = `tx-${suffix}@example.com`;
    let createdId = '';

    await expect(
      unitOfWork.runInTransaction(async (tx) => {
        const user = await users.create(
          {
            email,
            passwordHash: 'hash',
          },
          tx,
        );
        createdId = user.id;
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');

    expect(createdId).not.toBe('');
    expect(await users.findById(createdId)).toBeNull();

    const committed = await unitOfWork.runInTransaction(async (tx) => {
      return users.create(
        {
          email,
          passwordHash: 'hash',
        },
        tx,
      );
    });
    created.userIds.push(committed.id);
    expect(await users.findById(committed.id, undefined)).toMatchObject({
      email,
    });
  });
});
