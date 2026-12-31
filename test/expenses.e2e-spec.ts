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

describe('Expense create, list, and read (e2e)', () => {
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

  it('creates an equal expense, lists it, reads it, and updates pendingExpenseCount', async () => {
    const owner = await createVerifiedUser('expense-owner');
    const qattahId = await createQattah(owner.token);
    const ownerId = await ownerMembershipId(qattahId);

    const activeMember = await createVerifiedUser('expense-active');
    const activeMembership = await prisma.membership.create({
      data: {
        qattahId,
        userId: activeMember.userId,
        email: activeMember.email,
        role: 'member',
        status: 'active',
        invitedBy: owner.userId,
        createdAt: new Date('2026-01-02T00:00:00.000Z'),
      },
    });
    const pendingMembership = await prisma.membership.create({
      data: {
        qattahId,
        email: uniqueEmail('expense-pending'),
        role: 'member',
        status: 'pending',
        invitedBy: owner.userId,
        createdAt: new Date('2026-01-03T00:00:00.000Z'),
      },
    });
    await prisma.membership.update({
      where: { id: ownerId },
      data: { createdAt: new Date('2026-01-01T00:00:00.000Z') },
    });

    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(201);

    expect(created.body).toEqual({
      id: created.body.id,
      qattahId,
      description: 'Dinner',
      amount: '100.00',
      currency: 'EGP',
      expenseDate: '2026-12-31',
      splitType: 'equal',
      status: 'pending_approval',
      version: 1,
      paidByMembershipId: ownerId,
      createdBy: owner.userId,
      shares: [
        { membershipId: ownerId, amount: '33.34' },
        { membershipId: activeMembership.id, amount: '33.33' },
        { membershipId: pendingMembership.id, amount: '33.33' },
      ],
      votes: [
        {
          membershipId: ownerId,
          decision: 'approved',
          automatic: true,
        },
      ],
    });

    const listed = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(listed.body).toEqual({
      items: [
        {
          id: created.body.id,
          description: 'Dinner',
          amount: '100.00',
          currency: 'EGP',
          expenseDate: '2026-12-31',
          splitType: 'equal',
          status: 'pending_approval',
          version: 1,
          paidByMembershipId: ownerId,
          createdBy: owner.userId,
        },
      ],
    });
    expect(listed.body.items[0].shares).toBeUndefined();
    expect(listed.body.items[0].votes).toBeUndefined();

    const read = await request(app.getHttpServer())
      .get(`/api/expenses/${created.body.id as string}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(read.body).toEqual(created.body);

    const qattahList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(qattahList.body.items[0].pendingExpenseCount).toBe(1);
  });

  it('creates a manual expense with a pending payer and a stored zero share', async () => {
    const owner = await createVerifiedUser('manual-owner');
    const qattahId = await createQattah(owner.token);
    const ownerId = await ownerMembershipId(qattahId);
    const pendingMembership = await prisma.membership.create({
      data: {
        qattahId,
        email: uniqueEmail('manual-pending'),
        role: 'member',
        status: 'pending',
        invitedBy: owner.userId,
        createdAt: new Date('2026-01-03T00:00:00.000Z'),
      },
    });
    await prisma.membership.update({
      where: { id: ownerId },
      data: { createdAt: new Date('2026-01-01T00:00:00.000Z') },
    });

    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: '  Taxi  ',
        amount: '90.00',
        expenseDate: '2026-12-30',
        paidByMembershipId: pendingMembership.id,
        splitType: 'manual',
        shares: [{ membershipId: pendingMembership.id, amount: '90.00' }],
      })
      .expect(201);

    expect(created.body.description).toBe('Taxi');
    expect(created.body.paidByMembershipId).toBe(pendingMembership.id);
    expect(created.body.splitType).toBe('manual');
    expect(created.body.status).toBe('approved');
    expect(created.body.shares).toEqual([
      { membershipId: ownerId, amount: '0.00' },
      { membershipId: pendingMembership.id, amount: '90.00' },
    ]);
  });

  it('approves immediately when the creator is the only active member', async () => {
    const owner = await createVerifiedUser('solo-owner');
    const qattahId = await createQattah(owner.token);

    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Coffee',
        amount: '40.00',
        expenseDate: '2027-01-02',
        splitType: 'equal',
      })
      .expect(201);

    expect(created.body.status).toBe('approved');
    expect(created.body.votes).toEqual([
      {
        membershipId: await ownerMembershipId(qattahId),
        decision: 'approved',
        automatic: true,
      },
    ]);

    const qattahList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(qattahList.body.items[0].pendingExpenseCount).toBe(0);
  });

  it('lists expenses by expenseDate then createdAt and returns an empty list', async () => {
    const owner = await createVerifiedUser('list-owner');
    const emptyQattahId = await createQattah(owner.token);

    const empty = await request(app.getHttpServer())
      .get(`/api/qattahs/${emptyQattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(empty.body).toEqual({ items: [] });

    const older = await request(app.getHttpServer())
      .post(`/api/qattahs/${emptyQattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Older',
        amount: '10.00',
        expenseDate: '2026-12-01',
        splitType: 'equal',
      })
      .expect(201);
    const newer = await request(app.getHttpServer())
      .post(`/api/qattahs/${emptyQattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Newer',
        amount: '20.00',
        expenseDate: '2026-12-20',
        splitType: 'equal',
      })
      .expect(201);

    const listed = await request(app.getHttpServer())
      .get(`/api/qattahs/${emptyQattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(listed.body.items.map((item: { id: string }) => item.id)).toEqual([
      newer.body.id,
      older.body.id,
    ]);
  });

  it('returns VALIDATION_ERROR, SPLIT_SUM_MISMATCH, and INVALID_PAYER for invalid create input', async () => {
    const owner = await createVerifiedUser('validate-owner');
    const qattahId = await createQattah(owner.token);
    const ownerId = await ownerMembershipId(qattahId);
    const rejected = await prisma.membership.create({
      data: {
        qattahId,
        email: uniqueEmail('rejected-payer'),
        role: 'member',
        status: 'rejected',
        invitedBy: owner.userId,
      },
    });

    const equalWithShares = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
        shares: [{ membershipId: ownerId, amount: '100.00' }],
      })
      .expect(400);
    expect(equalWithShares.body.error.code).toBe('VALIDATION_ERROR');

    const manualWithoutShares = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'manual',
      })
      .expect(400);
    expect(manualWithoutShares.body.error.code).toBe('VALIDATION_ERROR');

    const zeroAmount = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '0.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(400);
    expect(zeroAmount.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request body or params failed validation',
      },
    });

    const mismatch = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'manual',
        shares: [{ membershipId: ownerId, amount: '40.00' }],
      })
      .expect(400);
    expect(mismatch.body).toEqual({
      error: {
        code: 'SPLIT_SUM_MISMATCH',
        message: 'Manual shares do not sum to the expense amount',
      },
    });

    const invalidPayer = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        paidByMembershipId: rejected.id,
        splitType: 'equal',
      })
      .expect(409);
    expect(invalidPayer.body).toEqual({
      error: {
        code: 'INVALID_PAYER',
        message: 'Payer membership is not on this Qattah',
      },
    });

    const shortDescription = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: '   ',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(400);
    expect(shortDescription.body.error.code).toBe('VALIDATION_ERROR');

    const badDate = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '31-12-2026',
        splitType: 'equal',
      })
      .expect(400);
    expect(badDate.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns the documented 404, UUID, and auth errors', async () => {
    const owner = await createVerifiedUser('auth-owner');
    const stranger = await createVerifiedUser('auth-stranger');
    const qattahId = await createQattah(owner.token);

    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '15.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(201);

    const nonMemberList = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .expect(404);
    expect(nonMemberList.body).toEqual({
      error: {
        code: 'QATTAH_NOT_FOUND',
        message: 'Qattah does not exist or caller is not a full member',
      },
    });

    const unknownQattah = await request(app.getHttpServer())
      .get(`/api/qattahs/${randomUUID()}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(404);
    expect(unknownQattah.body.error.code).toBe('QATTAH_NOT_FOUND');

    const nonMemberRead = await request(app.getHttpServer())
      .get(`/api/expenses/${created.body.id as string}`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .expect(404);
    expect(nonMemberRead.body).toEqual({
      error: {
        code: 'EXPENSE_NOT_FOUND',
        message: 'Expense does not exist or caller cannot see it',
      },
    });

    const unknownExpense = await request(app.getHttpServer())
      .get(`/api/expenses/${randomUUID()}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(404);
    expect(unknownExpense.body.error.code).toBe('EXPENSE_NOT_FOUND');

    const badQattahId = await request(app.getHttpServer())
      .get('/api/qattahs/not-a-uuid/expenses')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(400);
    expect(badQattahId.body.error.code).toBe('VALIDATION_ERROR');

    const badExpenseId = await request(app.getHttpServer())
      .get('/api/expenses/not-a-uuid')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(400);
    expect(badExpenseId.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .send({
        description: 'Dinner',
        amount: '15.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(401);
    expect(missing.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    const invalid = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', 'Bearer not-a-jwt')
      .expect(401);
    expect(invalid.body.error.code).toBe('UNAUTHORIZED');

    await prisma.user.update({
      where: { id: owner.userId },
      data: { status: 'pending_verification' },
    });
    const inactive = await request(app.getHttpServer())
      .get(`/api/expenses/${created.body.id as string}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(401);
    expect(inactive.body.error.code).toBe('UNAUTHORIZED');
  });
});
