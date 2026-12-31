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

describe('Expense approve and reject (e2e)', () => {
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

  async function createPendingExpense(
    token: string,
    qattahId: string,
  ): Promise<string> {
    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(201);
    return created.body.id as string;
  }

  it('keeps a multi-member expense pending until every active member approves', async () => {
    const owner = await createVerifiedUser('vote-owner');
    const member = await createVerifiedUser('vote-member');
    const qattahId = await createQattah(owner.token);
    const ownerMembership = await ownerMembershipId(qattahId);
    const memberMembership = await prisma.membership.create({
      data: {
        qattahId,
        userId: member.userId,
        email: member.email,
        role: 'member',
        status: 'active',
        invitedBy: owner.userId,
      },
    });

    const joined = await createVerifiedUser('vote-joined');
    await prisma.membership.create({
      data: {
        qattahId,
        userId: joined.userId,
        email: joined.email,
        role: 'member',
        status: 'active',
        invitedBy: owner.userId,
      },
    });

    const expenseId = await createPendingExpense(owner.token, qattahId);

    const first = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/approve`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    expect(first.body.status).toBe('pending_approval');
    expect(first.body.votes).toEqual(
      expect.arrayContaining([
        {
          membershipId: ownerMembership,
          decision: 'approved',
          automatic: true,
        },
        {
          membershipId: memberMembership.id,
          decision: 'approved',
          automatic: false,
        },
      ]),
    );

    const blocked = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/approve`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(409);
    expect(blocked.body.error.code).toBe('ALREADY_VOTED');

    const stillPending = await request(app.getHttpServer())
      .get(`/api/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(stillPending.body.status).toBe('pending_approval');

    const completed = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/approve`)
      .set('Authorization', `Bearer ${joined.token}`)
      .expect(200);
    expect(completed.body.status).toBe('approved');

    const qattahList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(qattahList.body.items[0].pendingExpenseCount).toBe(0);
  });

  it('rejects a pending expense and drops pendingExpenseCount', async () => {
    const owner = await createVerifiedUser('reject-owner');
    const member = await createVerifiedUser('reject-member');
    const qattahId = await createQattah(owner.token);
    await prisma.membership.create({
      data: {
        qattahId,
        userId: member.userId,
        email: member.email,
        role: 'member',
        status: 'active',
        invitedBy: owner.userId,
      },
    });
    const expenseId = await createPendingExpense(owner.token, qattahId);

    const rejected = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/reject`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    expect(rejected.body.status).toBe('rejected');
    expect(rejected.body.votes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          decision: 'rejected',
          automatic: false,
        }),
      ]),
    );

    const qattahList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(qattahList.body.items[0].pendingExpenseCount).toBe(0);
  });

  it('returns ALREADY_VOTED, EXPENSE_NOT_PENDING, EXPENSE_NOT_FOUND, and auth errors', async () => {
    const owner = await createVerifiedUser('error-owner');
    const member = await createVerifiedUser('error-member');
    const stranger = await createVerifiedUser('error-stranger');
    const pendingUser = await createVerifiedUser('error-pending');
    const qattahId = await createQattah(owner.token);
    await prisma.membership.create({
      data: {
        qattahId,
        userId: member.userId,
        email: member.email,
        role: 'member',
        status: 'active',
        invitedBy: owner.userId,
      },
    });
    const extra = await createVerifiedUser('error-extra');
    await prisma.membership.create({
      data: {
        qattahId,
        userId: extra.userId,
        email: extra.email,
        role: 'member',
        status: 'active',
        invitedBy: owner.userId,
      },
    });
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
    const expenseId = await createPendingExpense(owner.token, qattahId);

    const creatorAgain = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/approve`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(409);
    expect(creatorAgain.body).toEqual({
      error: {
        code: 'ALREADY_VOTED',
        message: 'Member already voted on the current expense version',
      },
    });

    await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/approve`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    const second = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/reject`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(409);
    expect(second.body.error.code).toBe('ALREADY_VOTED');

    await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/approve`)
      .set('Authorization', `Bearer ${extra.token}`)
      .expect(200);
    const closed = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/approve`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(400);
    expect(closed.body).toEqual({
      error: {
        code: 'EXPENSE_NOT_PENDING',
        message: 'Vote attempted on an expense that is no longer pending',
      },
    });

    const rejectedExpense = await createPendingExpense(owner.token, qattahId);
    await request(app.getHttpServer())
      .post(`/api/expenses/${rejectedExpense}/reject`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    const rejectedAgain = await request(app.getHttpServer())
      .post(`/api/expenses/${rejectedExpense}/approve`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(400);
    expect(rejectedAgain.body.error.code).toBe('EXPENSE_NOT_PENDING');

    const pendingInvitee = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/approve`)
      .set('Authorization', `Bearer ${pendingUser.token}`)
      .expect(404);
    expect(pendingInvitee.body).toEqual({
      error: {
        code: 'EXPENSE_NOT_FOUND',
        message: 'Expense does not exist or caller cannot see it',
      },
    });

    const nonMember = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/reject`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .expect(404);
    expect(nonMember.body.error.code).toBe('EXPENSE_NOT_FOUND');

    const unknown = await request(app.getHttpServer())
      .post(`/api/expenses/${randomUUID()}/approve`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(404);
    expect(unknown.body.error.code).toBe('EXPENSE_NOT_FOUND');

    const badId = await request(app.getHttpServer())
      .post('/api/expenses/not-a-uuid/approve')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/approve`)
      .expect(401);
    expect(missing.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    const invalid = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/reject`)
      .set('Authorization', 'Bearer not-a-jwt')
      .expect(401);
    expect(invalid.body.error.code).toBe('UNAUTHORIZED');

    await prisma.user.update({
      where: { id: owner.userId },
      data: { status: 'pending_verification' },
    });
    const inactive = await request(app.getHttpServer())
      .post(`/api/expenses/${expenseId}/approve`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(401);
    expect(inactive.body.error.code).toBe('UNAUTHORIZED');
  });
});
