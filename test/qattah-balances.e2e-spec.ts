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

describe('Qattah balances (e2e)', () => {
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

  async function createExpense(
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

  function piastersFromBalance(balance: string): number {
    const sign = balance.startsWith('-') ? -1 : 1;
    const [pounds, piasters] = balance.replace('-', '').split('.');
    return sign * (Number(pounds) * 100 + Number(piasters));
  }

  it('returns zero balances when there is no approved expense', async () => {
    const owner = await createVerifiedUser('balance-zero');
    const qattahId = await createQattah(owner.token);

    const list = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(list.body.items[0].myBalance).toBe('0.00');

    const detail = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(detail.body.members[0].balance).toBe('0.00');
  });

  it('updates list and detail balances after approval and ignores pending or rejected expenses', async () => {
    const owner = await createVerifiedUser('balance-owner');
    const member = await createVerifiedUser('balance-member');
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

    const pendingId = await createExpense(owner.token, qattahId);
    const pendingList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(pendingList.body.items[0].myBalance).toBe('0.00');

    await request(app.getHttpServer())
      .post(`/api/expenses/${pendingId}/reject`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    const rejectedDetail = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(
      rejectedDetail.body.members.every(
        (row: { balance: string }) => row.balance === '0.00',
      ),
    ).toBe(true);

    const approvedId = await createExpense(owner.token, qattahId);
    await request(app.getHttpServer())
      .post(`/api/expenses/${approvedId}/approve`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);

    const ownerList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(ownerList.body.items[0].myBalance).toBe('50.00');

    const memberList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    expect(memberList.body.items[0].myBalance).toBe('-50.00');

    const detail = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    const balances = new Map(
      detail.body.members.map(
        (row: { membershipId: string; balance: string }) => [
          row.membershipId,
          row.balance,
        ],
      ),
    );
    expect(balances.get(ownerMembership)).toBe('50.00');
    expect(balances.get(memberMembership.id)).toBe('-50.00');
  });

  it('includes a pending invitee and keeps closed membership amounts in the zero sum', async () => {
    const owner = await createVerifiedUser('balance-pending-owner');
    const qattahId = await createQattah(owner.token);
    const ownerMembership = await ownerMembershipId(qattahId);
    const pendingMembership = await prisma.membership.create({
      data: {
        qattahId,
        email: uniqueEmail('balance-pending'),
        role: 'member',
        status: 'pending',
        invitedBy: owner.userId,
      },
    });

    await createExpense(owner.token, qattahId);

    const pendingDetail = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    const pendingBalances = new Map(
      pendingDetail.body.members.map(
        (row: { membershipId: string; balance: string }) => [
          row.membershipId,
          row.balance,
        ],
      ),
    );
    expect(pendingBalances.get(ownerMembership)).toBe('50.00');
    expect(pendingBalances.get(pendingMembership.id)).toBe('-50.00');

    await prisma.membership.update({
      where: { id: pendingMembership.id },
      data: { status: 'expired' },
    });

    const closedDetail = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(closedDetail.body.members).toHaveLength(1);
    expect(closedDetail.body.members[0].membershipId).toBe(ownerMembership);
    expect(closedDetail.body.members[0].balance).toBe('50.00');

    const memberships = await prisma.membership.findMany({
      where: { qattahId },
    });
    const approved = await prisma.expense.findMany({
      where: { qattahId, status: 'approved' },
    });
    const shares = await prisma.expenseShare.findMany({
      where: { expenseId: { in: approved.map((row) => row.id) } },
    });
    const totals = new Map(memberships.map((row) => [row.id, 0]));
    for (const expense of approved) {
      totals.set(
        expense.paidByMembershipId,
        (totals.get(expense.paidByMembershipId) ?? 0) + expense.amountPiasters,
      );
    }
    for (const share of shares) {
      totals.set(
        share.membershipId,
        (totals.get(share.membershipId) ?? 0) - share.amountPiasters,
      );
    }
    expect([...totals.values()].reduce((sum, value) => sum + value, 0)).toBe(0);
    expect(totals.get(pendingMembership.id)).toBe(-5000);
    expect(
      piastersFromBalance(closedDetail.body.members[0].balance as string) +
        (totals.get(pendingMembership.id) ?? 0),
    ).toBe(0);
  });

  it('returns existing Qattah auth and not-found errors', async () => {
    const owner = await createVerifiedUser('balance-error-owner');
    const stranger = await createVerifiedUser('balance-error-stranger');
    const qattahId = await createQattah(owner.token);

    const nonMember = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .expect(404);
    expect(nonMember.body).toEqual({
      error: {
        code: 'QATTAH_NOT_FOUND',
        message: 'Qattah does not exist or caller is not a full member',
      },
    });

    const badId = await request(app.getHttpServer())
      .get('/api/qattahs/not-a-uuid')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(app.getHttpServer())
      .get('/api/qattahs')
      .expect(401);
    expect(missing.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    const invalid = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', 'Bearer not-a-jwt')
      .expect(401);
    expect(invalid.body.error.code).toBe('UNAUTHORIZED');

    await prisma.user.update({
      where: { id: owner.userId },
      data: { status: 'pending_verification' },
    });
    const inactive = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(401);
    expect(inactive.body.error.code).toBe('UNAUTHORIZED');
  });
});
