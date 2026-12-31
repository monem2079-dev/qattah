import { randomUUID } from 'node:crypto';
import { INestApplication, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/configure-app.js';
import { InvitationExpiryJob } from '../src/invitations/invitation-expiry.job.js';
import { MAIL_TRANSPORT } from '../src/mail/mail-transport.js';
import { MemoryMailTransport } from '../src/mail/memory-mail.transport.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { requireDatabaseUrl } from '../src/require-database-url.js';
import { requireJwtSecret } from '../src/require-jwt-secret.js';
import { requireMailConfig } from '../src/require-mail-config.js';
import { raiseAuthRateLimitForTests } from './raise-auth-rate-limit.js';

const RATE_LIMITED_BODY = {
  error: {
    code: 'RATE_LIMITED',
    message: 'Too many requests',
  },
};

async function startApp(options: {
  memoryTransport: MemoryMailTransport;
  raiseRateLimit: boolean;
}): Promise<{ app: INestApplication<App>; prisma: PrismaService }> {
  let builder = Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(MAIL_TRANSPORT)
    .useValue(options.memoryTransport);

  if (options.raiseRateLimit) {
    builder = raiseAuthRateLimitForTests(builder);
  }

  const moduleFixture: TestingModule = await builder.compile();
  const app = moduleFixture.createNestApplication();
  const configService = app.get(ConfigService);
  requireDatabaseUrl(configService);
  requireJwtSecret(configService);
  requireMailConfig(configService);
  configureApp(app);
  await app.init();

  return { app, prisma: app.get(PrismaService) };
}

describe('Auth rate limits (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let memoryTransport: MemoryMailTransport;
  const createdEmails: string[] = [];
  const createdQattahIds: string[] = [];

  beforeEach(async () => {
    memoryTransport = new MemoryMailTransport();
    ({ app, prisma } = await startApp({
      memoryTransport,
      raiseRateLimit: false,
    }));
  });

  afterEach(async () => {
    if (createdQattahIds.length > 0) {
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

  async function exhaust(
    send: () => request.Test,
    allowedStatus: number,
  ): Promise<void> {
    for (let index = 0; index < 10; index += 1) {
      await send().expect(allowedStatus);
    }

    const limited = await send().expect(429);
    expect(limited.body).toEqual(RATE_LIMITED_BODY);
  }

  it('returns RATE_LIMITED on the eleventh register request from the same IP', async () => {
    await exhaust(() => {
      const email = uniqueEmail('limit-register');
      createdEmails.push(email);
      return request(app.getHttpServer()).post('/api/auth/register').send({
        email,
        password: 'secret123',
        passwordConfirmation: 'secret123',
      });
    }, 201);
  });

  it('returns RATE_LIMITED on the eleventh login request from the same IP', async () => {
    await exhaust(
      () =>
        request(app.getHttpServer()).post('/api/auth/login').send({
          email: 'missing@example.com',
          password: 'secret123',
        }),
      401,
    );
  });

  it('returns RATE_LIMITED on the eleventh resend-verification request from the same IP', async () => {
    await exhaust(
      () =>
        request(app.getHttpServer())
          .post('/api/auth/resend-verification')
          .send({ email: 'missing@example.com' }),
      200,
    );
  });

  it('returns RATE_LIMITED on the eleventh forgot-password request from the same IP', async () => {
    await exhaust(
      () =>
        request(app.getHttpServer())
          .post('/api/auth/forgot-password')
          .send({ email: 'missing@example.com' }),
      200,
    );
  });

  it('returns RATE_LIMITED on the eleventh reset-password request from the same IP', async () => {
    await exhaust(
      () =>
        request(app.getHttpServer()).post('/api/auth/reset-password').send({
          token: 'missing-reset-token',
          password: 'secret123',
          passwordConfirmation: 'secret123',
        }),
      401,
    );
  });

  it('does not rate-limit invitation resend', async () => {
    const ownerEmail = uniqueEmail('limit-resend-owner');
    createdEmails.push(ownerEmail);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email: ownerEmail,
        password: 'secret123',
        passwordConfirmation: 'secret123',
      })
      .expect(201);
    const verifyToken = (memoryTransport.sent[0]?.text ?? '').match(
      /^Token: (.+)$/m,
    )?.[1];
    expect(verifyToken).toBeDefined();
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: verifyToken })
      .expect(200);
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: ownerEmail, password: 'secret123' })
      .expect(200);

    const qattah = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${login.body.token as string}`)
      .send({ name: 'Rate limit ledger' })
      .expect(201);
    createdQattahIds.push(qattah.body.id as string);

    const invited = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattah.body.id as string}/invitations`)
      .set('Authorization', `Bearer ${login.body.token as string}`)
      .send({ email: uniqueEmail('limit-resend-target') })
      .expect(201);

    for (let index = 0; index < 11; index += 1) {
      await request(app.getHttpServer())
        .post(
          `/api/qattahs/${qattah.body.id as string}/invitations/${invited.body.invitationId as string}/resend`,
        )
        .set('Authorization', `Bearer ${login.body.token as string}`)
        .expect(200);
    }
  });
});

describe('Application logging (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let memoryTransport: MemoryMailTransport;
  const createdEmails: string[] = [];
  const createdQattahIds: string[] = [];
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    memoryTransport = new MemoryMailTransport();
    ({ app, prisma } = await startApp({
      memoryTransport,
      raiseRateLimit: true,
    }));
    logSpy = vi.spyOn(Logger.prototype, 'log');
    errorSpy = vi.spyOn(Logger.prototype, 'error');
  });

  afterEach(async () => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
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

  function loggedText(): string {
    return JSON.stringify([...logSpy.mock.calls, ...errorSpy.mock.calls]);
  }

  function latestToken(): string {
    const text = memoryTransport.sent.at(-1)?.text ?? '';
    const match = text.match(/^Token: (.+)$/m);
    expect(match?.[1]).toBeDefined();
    return match?.[1] ?? '';
  }

  async function register(email: string): Promise<void> {
    createdEmails.push(email);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email,
        password: 'secret123',
        passwordConfirmation: 'secret123',
      })
      .expect(201);
  }

  async function registerAndVerify(email: string): Promise<string> {
    await register(email);
    const token = latestToken();
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token })
      .expect(200);
    return token;
  }

  async function login(email: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: 'secret123' })
      .expect(200);
    return response.body.token as string;
  }

  it('logs the required events and omits passwords and raw tokens', async () => {
    const ownerEmail = uniqueEmail('log-owner');
    const memberEmail = uniqueEmail('log-member');
    const rejectEmail = uniqueEmail('log-reject');
    const expireEmail = uniqueEmail('log-expire');
    const password = 'secret123';

    await register(ownerEmail);
    const ownerVerifyToken = latestToken();
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: 'unknown-verification-token' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: ownerVerifyToken })
      .expect(200);

    await registerAndVerify(memberEmail);
    await registerAndVerify(rejectEmail);
    const ownerToken = await login(ownerEmail);
    const memberToken = await login(memberEmail);
    const rejectToken = await login(rejectEmail);

    const qattah = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Logging ledger' })
      .expect(201);
    const qattahId = qattah.body.id as string;
    createdQattahIds.push(qattahId);

    const memberInvite = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: memberEmail })
      .expect(201);
    await request(app.getHttpServer())
      .post(
        `/api/invitations/${memberInvite.body.invitationId as string}/accept`,
      )
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);

    const rejectInvite = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: rejectEmail })
      .expect(201);
    await request(app.getHttpServer())
      .post(
        `/api/invitations/${rejectInvite.body.invitationId as string}/reject`,
      )
      .set('Authorization', `Bearer ${rejectToken}`)
      .expect(200);

    const expireInvite = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: expireEmail })
      .expect(201);
    const inspectToken = (
      memoryTransport.sent.find((message) => message.to === expireEmail)?.text ??
      ''
    ).match(/^Invitation token: (.+)$/m)?.[1];
    expect(inspectToken).toBeDefined();
    await prisma.invitation.update({
      where: { id: expireInvite.body.invitationId as string },
      data: { expiresAt: new Date('2020-01-01T00:00:00.000Z') },
    });
    await request(app.getHttpServer())
      .get(`/api/invitations/token/${inspectToken}`)
      .expect(200);

    const createdExpense = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/api/expenses/${createdExpense.body.id as string}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        description: 'Dinner edit',
        amount: '120.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/expenses/${createdExpense.body.id as string}/approve`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);

    const rejectedExpense = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        description: 'Taxi',
        amount: '40.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/expenses/${rejectedExpense.body.id as string}/reject`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);

    memoryTransport.failNextSend = true;
    const mailFailEmail = uniqueEmail('log-mailfail');
    await register(mailFailEmail);

    const logs = loggedText();
    expect(logs).toContain('account.registered');
    expect(logs).toContain('account.confirmation_failed');
    expect(logs).toContain('INVALID_TOKEN');
    expect(logs).toContain('account.confirmed');
    expect(logs).toContain('qattah.created');
    expect(logs).toContain('invitation.created');
    expect(logs).toContain('invitation.accepted');
    expect(logs).toContain('invitation.rejected');
    expect(logs).toContain('invitation.expired');
    expect(logs).toContain('expense.created');
    expect(logs).toContain('expense.edited');
    expect(logs).toContain('expense.approved');
    expect(logs).toContain('expense.rejected');
    expect(logs).toContain('Failed to send email');
    expect(logs).not.toContain(password);
    expect(logs).not.toContain(ownerVerifyToken);
    expect(logs).not.toContain(inspectToken);
    expect(logs).not.toContain(process.env.JWT_SECRET ?? 'missing-jwt-secret');
  });

  it('logs TOKEN_EXPIRED confirmation failure and expire writes from list, accept, reject, create, and the daily job', async () => {
    const ownerEmail = uniqueEmail('log-expire-owner');
    await register(ownerEmail);
    const ownerRawToken = latestToken();
    const owner = await prisma.user.findUnique({ where: { email: ownerEmail } });
    expect(owner).not.toBeNull();
    await prisma.emailToken.updateMany({
      where: { userId: owner!.id, type: 'email_verification' },
      data: { expiresAt: new Date('2020-01-01T00:00:00.000Z') },
    });
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: ownerRawToken })
      .expect(410);

    await prisma.user.update({
      where: { id: owner!.id },
      data: { status: 'active', emailVerifiedAt: new Date() },
    });
    const ownerToken = await login(ownerEmail);

    const inviteeEmail = uniqueEmail('log-expire-invitee');
    await registerAndVerify(inviteeEmail);
    const inviteeToken = await login(inviteeEmail);

    const qattah = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Expire log ledger' })
      .expect(201);
    const qattahId = qattah.body.id as string;
    createdQattahIds.push(qattahId);

    async function invitePastDue(): Promise<string> {
      const created = await request(app.getHttpServer())
        .post(`/api/qattahs/${qattahId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: inviteeEmail })
        .expect(201);
      await prisma.invitation.update({
        where: { id: created.body.invitationId as string },
        data: { expiresAt: new Date('2020-01-01T00:00:00.000Z') },
      });
      return created.body.invitationId as string;
    }

    const listId = await invitePastDue();
    await request(app.getHttpServer())
      .get('/api/invitations')
      .set('Authorization', `Bearer ${inviteeToken}`)
      .expect(200);

    const acceptId = await invitePastDue();
    await request(app.getHttpServer())
      .post(`/api/invitations/${acceptId}/accept`)
      .set('Authorization', `Bearer ${inviteeToken}`)
      .expect(400);

    const rejectId = await invitePastDue();
    await request(app.getHttpServer())
      .post(`/api/invitations/${rejectId}/reject`)
      .set('Authorization', `Bearer ${inviteeToken}`)
      .expect(400);

    const createExpireId = await invitePastDue();
    const recreated = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: inviteeEmail })
      .expect(201);
    const jobId = recreated.body.invitationId as string;
    await prisma.invitation.update({
      where: { id: jobId },
      data: { expiresAt: new Date('2020-01-01T00:00:00.000Z') },
    });
    await app.get(InvitationExpiryJob).expireLeftoverPendingInvitations();

    const logs = loggedText();
    expect(logs).toContain('account.confirmation_failed');
    expect(logs).toContain('TOKEN_EXPIRED');
    expect(logs).toContain(`invitationId=${listId}`);
    expect(logs).toContain(`invitationId=${acceptId}`);
    expect(logs).toContain(`invitationId=${rejectId}`);
    expect(logs).toContain(`invitationId=${createExpireId}`);
    expect(logs).toContain(`invitationId=${jobId}`);
    expect(logs).toContain('invitation.expired');
    expect(logs).not.toContain(ownerRawToken);
  });
});
