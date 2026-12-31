import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/configure-app.js';
import { MAIL_TRANSPORT } from '../src/mail/mail-transport.js';
import { MemoryMailTransport } from '../src/mail/memory-mail.transport.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { requireDatabaseUrl } from '../src/require-database-url.js';
import { requireJwtSecret } from '../src/require-jwt-secret.js';
import { requireMailConfig } from '../src/require-mail-config.js';
import { raiseAuthRateLimitForTests } from './raise-auth-rate-limit.js';

describe('Expense edit (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let memoryTransport: MemoryMailTransport;
  const createdEmails: string[] = [];
  const createdQattahIds: string[] = [];

  beforeEach(async () => {
    memoryTransport = new MemoryMailTransport();
    const moduleFixture: TestingModule = await raiseAuthRateLimitForTests(
      Test.createTestingModule({
        imports: [AppModule],
      }).overrideProvider(MAIL_TRANSPORT).useValue(memoryTransport),
    ).compile();

    app = moduleFixture.createNestApplication();
    const configService = app.get(ConfigService);
    requireDatabaseUrl(configService);
    requireJwtSecret(configService);
    requireMailConfig(configService);
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterEach(async () => {
    if (createdQattahIds.length > 0) {
      const expenses = await prisma.expense.findMany({
        where: { qattahId: { in: createdQattahIds } },
        select: { id: true },
      });
      const expenseIds = expenses.map((row) => row.id);
      if (expenseIds.length > 0) {
        await prisma.expenseShare.deleteMany({
          where: { expenseId: { in: expenseIds } },
        });
        await prisma.expenseVote.deleteMany({
          where: { expenseId: { in: expenseIds } },
        });
        await prisma.expense.deleteMany({
          where: { id: { in: expenseIds } },
        });
      }
      await prisma.qattah.deleteMany({
        where: { id: { in: createdQattahIds } },
      });
      createdQattahIds.length = 0;
    }
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
      createdEmails.length = 0;
    }
    await app.close();
  });

  function uniqueEmail(prefix: string): string {
    return `${prefix}-${randomUUID()}@example.com`.toLowerCase();
  }

  function rawTokenFromLatestEmail(): string {
    const text = memoryTransport.sent.at(-1)?.text ?? '';
    const match = text.match(/^Token: (.+)$/m);
    expect(match?.[1]).toBeDefined();
    return match?.[1] ?? '';
  }

  async function registerAndVerify(email: string): Promise<void> {
    createdEmails.push(email);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email,
        password: 'secret123',
        passwordConfirmation: 'secret123',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: rawTokenFromLatestEmail() })
      .expect(200);
  }

  async function login(
    email: string,
  ): Promise<{ token: string; userId: string }> {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'secret123',
      })
      .expect(200);

    return {
      token: response.body.token as string,
      userId: response.body.user.id as string,
    };
  }

  async function createVerifiedUser(prefix: string): Promise<{
    email: string;
    token: string;
    userId: string;
  }> {
    const email = uniqueEmail(prefix);
    await registerAndVerify(email);
    const session = await login(email);
    return { email, ...session };
  }

  async function createQattah(token: string): Promise<string> {
    const created = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Maadi apartment' })
      .expect(201);
    createdQattahIds.push(created.body.id as string);
    return created.body.id as string;
  }

  async function ownerMembershipId(qattahId: string): Promise<string> {
    const membership = await prisma.membership.findFirst({
      where: { qattahId, role: 'owner' },
    });
    expect(membership?.id).toBeDefined();
    return membership?.id ?? '';
  }

  async function seedActiveMember(
    qattahId: string,
    user: { userId: string; email: string },
    invitedBy: string,
  ) {
    return prisma.membership.create({
      data: {
        qattahId,
        userId: user.userId,
        email: user.email,
        role: 'member',
        status: 'active',
        invitedBy,
      },
    });
  }

  function equalBody(overrides: Record<string, unknown> = {}) {
    return {
      description: 'Lunch',
      amount: '90.00',
      expenseDate: '2026-12-30',
      splitType: 'equal',
      ...overrides,
    };
  }

  async function createPendingExpense(
    token: string,
    qattahId: string,
    body: Record<string, unknown> = {
      description: 'Dinner',
      amount: '100.00',
      expenseDate: '2026-12-31',
      splitType: 'equal',
    },
  ): Promise<{ id: string; paidByMembershipId: string; version: number }> {
    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send(body)
      .expect(201);
    return {
      id: created.body.id as string,
      paidByMembershipId: created.body.paidByMembershipId as string,
      version: created.body.version as number,
    };
  }

  it('lets the creator edit a pending or rejected expense and restart approval', async () => {
    const owner = await createVerifiedUser('edit-owner');
    const member = await createVerifiedUser('edit-member');
    const extra = await createVerifiedUser('edit-extra');
    const qattahId = await createQattah(owner.token);
    const ownerMembership = await ownerMembershipId(qattahId);
    const memberMembership = await seedActiveMember(
      qattahId,
      member,
      owner.userId,
    );
    await seedActiveMember(qattahId, extra, owner.userId);

    const pending = await createPendingExpense(owner.token, qattahId, {
      description: 'Dinner',
      amount: '100.00',
      expenseDate: '2026-12-31',
      splitType: 'equal',
      paidByMembershipId: memberMembership.id,
    });

    await request(app.getHttpServer())
      .post(`/api/expenses/${pending.id}/approve`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);

    const editedPending = await request(app.getHttpServer())
      .patch(`/api/expenses/${pending.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody())
      .expect(200);
    expect(editedPending.body.version).toBe(2);
    expect(editedPending.body.status).toBe('pending_approval');
    expect(editedPending.body.description).toBe('Lunch');
    expect(editedPending.body.amount).toBe('90.00');
    expect(editedPending.body.paidByMembershipId).toBe(memberMembership.id);
    expect(editedPending.body.votes).toEqual([
      {
        membershipId: ownerMembership,
        decision: 'approved',
        automatic: true,
      },
    ]);
    expect(editedPending.body.shares).toHaveLength(3);

    const storedOldVotes = await prisma.expenseVote.findMany({
      where: { expenseId: pending.id, expenseVersion: 1 },
    });
    expect(storedOldVotes.length).toBeGreaterThan(1);

    const rejected = await createPendingExpense(owner.token, qattahId);
    await request(app.getHttpServer())
      .post(`/api/expenses/${rejected.id}/reject`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);

    const beforeEdit = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(beforeEdit.body.items[0].pendingExpenseCount).toBe(1);

    const editedRejected = await request(app.getHttpServer())
      .patch(`/api/expenses/${rejected.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody({ description: 'Taxi' }))
      .expect(200);
    expect(editedRejected.body.status).toBe('pending_approval');
    expect(editedRejected.body.version).toBe(2);
    expect(editedRejected.body.votes).toEqual([
      {
        membershipId: ownerMembership,
        decision: 'approved',
        automatic: true,
      },
    ]);

    const afterEdit = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(afterEdit.body.items[0].pendingExpenseCount).toBe(2);
  });

  it('recalculates an equal split from current memberships and approves a remaining one-member Qattah', async () => {
    const owner = await createVerifiedUser('split-owner');
    const member = await createVerifiedUser('split-member');
    const qattahId = await createQattah(owner.token);
    const memberMembership = await seedActiveMember(
      qattahId,
      member,
      owner.userId,
    );
    const expense = await createPendingExpense(owner.token, qattahId);

    const pendingUser = await createVerifiedUser('split-pending');
    await prisma.membership.create({
      data: {
        qattahId,
        userId: pendingUser.userId,
        email: pendingUser.email,
        role: 'member',
        status: 'pending',
        invitedBy: owner.userId,
      },
    });

    const edited = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody({ amount: '90.00' }))
      .expect(200);
    expect(edited.body.shares).toHaveLength(3);
    expect(
      edited.body.shares.map((share: { amount: string }) => share.amount),
    ).toEqual(['30.00', '30.00', '30.00']);

    await prisma.membership.update({
      where: { id: memberMembership.id },
      data: { status: 'rejected' },
    });
    await prisma.membership.updateMany({
      where: { qattahId, status: 'pending' },
      data: { status: 'rejected' },
    });

    const remaining = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody({ amount: '40.00', description: 'Solo' }))
      .expect(200);
    expect(remaining.body.status).toBe('approved');
    expect(remaining.body.version).toBe(3);
    expect(remaining.body.shares).toHaveLength(1);
    expect(remaining.body.shares[0].amount).toBe('40.00');
  });

  it('returns edit validation, authorization, and auth errors', async () => {
    const owner = await createVerifiedUser('edit-error-owner');
    const member = await createVerifiedUser('edit-error-member');
    const stranger = await createVerifiedUser('edit-error-stranger');
    const pendingUser = await createVerifiedUser('edit-error-pending');
    const qattahId = await createQattah(owner.token);
    const ownerMembership = await ownerMembershipId(qattahId);
    await seedActiveMember(qattahId, member, owner.userId);
    const pendingMembership = await prisma.membership.create({
      data: {
        qattahId,
        userId: pendingUser.userId,
        email: pendingUser.email,
        role: 'member',
        status: 'pending',
        invitedBy: owner.userId,
      },
    });
    const expense = await createPendingExpense(owner.token, qattahId, {
      description: 'Dinner',
      amount: '100.00',
      expenseDate: '2026-12-31',
      splitType: 'equal',
      paidByMembershipId: pendingMembership.id,
    });

    const nonCreator = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${member.token}`)
      .send(equalBody())
      .expect(409);
    expect(nonCreator.body).toEqual({
      error: {
        code: 'EXPENSE_NOT_EDITABLE',
        message: 'Expense is approved, or caller is not the creator',
      },
    });

    const pendingInvitee = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${pendingUser.token}`)
      .send(equalBody())
      .expect(404);
    expect(pendingInvitee.body.error.code).toBe('EXPENSE_NOT_FOUND');

    const nonMember = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .send(equalBody())
      .expect(404);
    expect(nonMember.body.error.code).toBe('EXPENSE_NOT_FOUND');

    const unknown = await request(app.getHttpServer())
      .patch(`/api/expenses/${randomUUID()}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody())
      .expect(404);
    expect(unknown.body.error.code).toBe('EXPENSE_NOT_FOUND');

    const equalWithShares = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(
        equalBody({
          shares: [{ membershipId: ownerMembership, amount: '90.00' }],
        }),
      )
      .expect(400);
    expect(equalWithShares.body.error.code).toBe('VALIDATION_ERROR');

    const manualWithoutShares = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody({ splitType: 'manual' }))
      .expect(400);
    expect(manualWithoutShares.body.error.code).toBe('VALIDATION_ERROR');

    const zeroAmount = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody({ amount: '0.00' }))
      .expect(400);
    expect(zeroAmount.body.error.code).toBe('VALIDATION_ERROR');

    const mismatch = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Lunch',
        amount: '90.00',
        expenseDate: '2026-12-30',
        splitType: 'manual',
        shares: [{ membershipId: ownerMembership, amount: '10.00' }],
      })
      .expect(400);
    expect(mismatch.body.error.code).toBe('SPLIT_SUM_MISMATCH');

    await prisma.membership.update({
      where: { id: pendingMembership.id },
      data: { status: 'rejected' },
    });
    const closedPayer = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody())
      .expect(409);
    expect(closedPayer.body.error.code).toBe('INVALID_PAYER');

    const approved = await createPendingExpense(owner.token, qattahId);
    await request(app.getHttpServer())
      .post(`/api/expenses/${approved.id}/approve`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    const approvedEdit = await request(app.getHttpServer())
      .patch(`/api/expenses/${approved.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody())
      .expect(409);
    expect(approvedEdit.body.error.code).toBe('EXPENSE_NOT_EDITABLE');

    const badId = await request(app.getHttpServer())
      .patch('/api/expenses/not-a-uuid')
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody())
      .expect(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .send(equalBody())
      .expect(401);
    expect(missing.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    const invalid = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', 'Bearer not-a-jwt')
      .send(equalBody())
      .expect(401);
    expect(invalid.body.error.code).toBe('UNAUTHORIZED');

    await prisma.user.update({
      where: { id: owner.userId },
      data: { status: 'pending_verification' },
    });
    const inactive = await request(app.getHttpServer())
      .patch(`/api/expenses/${expense.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(equalBody())
      .expect(401);
    expect(inactive.body.error.code).toBe('UNAUTHORIZED');
  });
});
