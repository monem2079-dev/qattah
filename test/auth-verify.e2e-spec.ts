import { createHash, randomUUID } from 'node:crypto';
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

describe('POST /api/auth/verify-email and resend-verification (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let memoryTransport: MemoryMailTransport;
  const createdEmails: string[] = [];
  const createdShareIds: string[] = [];
  const createdExpenseIds: string[] = [];
  const createdInvitationIds: string[] = [];
  const createdMembershipIds: string[] = [];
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
    for (const id of createdShareIds) {
      await prisma.expenseShare.delete({ where: { id } }).catch(() => undefined);
    }
    for (const id of createdExpenseIds) {
      await prisma.expense.delete({ where: { id } }).catch(() => undefined);
    }
    for (const id of createdInvitationIds) {
      await prisma.invitation.delete({ where: { id } }).catch(() => undefined);
    }
    for (const id of createdMembershipIds) {
      await prisma.membership.delete({ where: { id } }).catch(() => undefined);
    }
    for (const id of createdQattahIds) {
      await prisma.qattah.delete({ where: { id } }).catch(() => undefined);
    }
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
      createdEmails.length = 0;
    }
    createdShareIds.length = 0;
    createdExpenseIds.length = 0;
    createdInvitationIds.length = 0;
    createdMembershipIds.length = 0;
    createdQattahIds.length = 0;
    await app.close();
  });

  function uniqueEmail(prefix: string): string {
    return `${prefix}-${randomUUID()}@example.com`;
  }

  function rawTokenFromLatestEmail(): string {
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

  it('activates the account, consumes the token, and returns the lowercase email', async () => {
    const email = uniqueEmail('verify');
    await register(email);
    const rawToken = rawTokenFromLatestEmail();

    const response = await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: rawToken })
      .expect(200);

    expect(response.body).toEqual({
      message: 'Email confirmed',
      email,
    });
    expect(response.body).not.toHaveProperty('token');
    expect(response.body).not.toHaveProperty('jwt');

    const user = await prisma.user.findUnique({ where: { email } });
    expect(user?.status).toBe('active');
    expect(user?.emailVerifiedAt).not.toBeNull();

    const token = await prisma.emailToken.findUnique({
      where: {
        tokenHash: createHash('sha256').update(rawToken).digest('hex'),
      },
    });
    expect(token?.usedAt).not.toBeNull();
  });

  it('returns INVALID_TOKEN, TOKEN_EXPIRED, and VALIDATION_ERROR with the HTTP error shape', async () => {
    const unknown = await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: 'unknown-token' })
      .expect(401);

    expect(unknown.body).toEqual({
      error: {
        code: 'INVALID_TOKEN',
        message: 'Token is missing, unknown, or already used',
      },
    });

    const email = uniqueEmail('used');
    await register(email);
    const rawToken = rawTokenFromLatestEmail();
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: rawToken })
      .expect(200);

    const reused = await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: rawToken })
      .expect(401);
    expect(reused.body.error.code).toBe('INVALID_TOKEN');

    const expiredEmail = uniqueEmail('expired');
    await register(expiredEmail);
    const expiredToken = rawTokenFromLatestEmail();
    const expiredUser = await prisma.user.findUnique({
      where: { email: expiredEmail },
    });
    await prisma.emailToken.updateMany({
      where: { userId: expiredUser?.id, type: 'email_verification' },
      data: { expiresAt: new Date('2020-01-01T00:00:00.000Z') },
    });

    const expired = await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: expiredToken })
      .expect(410);
    expect(expired.body).toEqual({
      error: {
        code: 'TOKEN_EXPIRED',
        message: 'Token lifetime ended',
      },
    });

    const invalidBody = await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({})
      .expect(400);
    expect(invalidBody.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalidBody.body.error.message).toBe(
      'Request body or params failed validation',
    );
    expect(invalidBody.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'token' })]),
    );
  });

  it('binds a pending invitation and keeps the share on the same membership', async () => {
    const ownerEmail = uniqueEmail('owner');
    const inviteeEmail = uniqueEmail('invitee');
    createdEmails.push(ownerEmail);

    const owner = await prisma.user.create({
      data: {
        email: ownerEmail,
        passwordHash: 'hash',
        status: 'active',
        emailVerifiedAt: new Date(),
      },
    });
    const qattah = await prisma.qattah.create({
      data: {
        name: 'Maadi apartment',
        ownerId: owner.id,
      },
    });
    createdQattahIds.push(qattah.id);

    const ownerMembership = await prisma.membership.create({
      data: {
        qattahId: qattah.id,
        userId: owner.id,
        email: ownerEmail,
        role: 'owner',
        status: 'active',
        joinedAt: new Date(),
      },
    });
    createdMembershipIds.push(ownerMembership.id);

    const pendingMembership = await prisma.membership.create({
      data: {
        qattahId: qattah.id,
        email: inviteeEmail,
        role: 'member',
        status: 'pending',
        invitedBy: owner.id,
      },
    });
    createdMembershipIds.push(pendingMembership.id);

    const invitation = await prisma.invitation.create({
      data: {
        membershipId: pendingMembership.id,
        qattahId: qattah.id,
        email: inviteeEmail,
        invitedBy: owner.id,
        tokenHash: `invite-${randomUUID()}`,
        expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      },
    });
    createdInvitationIds.push(invitation.id);

    const expense = await prisma.expense.create({
      data: {
        qattahId: qattah.id,
        createdBy: owner.id,
        paidByMembershipId: ownerMembership.id,
        description: 'Dinner',
        amountPiasters: 10000,
        expenseDate: new Date('2026-12-31'),
        splitType: 'equal',
      },
    });
    createdExpenseIds.push(expense.id);

    const share = await prisma.expenseShare.create({
      data: {
        expenseId: expense.id,
        membershipId: pendingMembership.id,
        amountPiasters: 5000,
      },
    });
    createdShareIds.push(share.id);

    await register(inviteeEmail);
    const rawToken = rawTokenFromLatestEmail();

    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: rawToken })
      .expect(200);

    const boundMembership = await prisma.membership.findUnique({
      where: { id: pendingMembership.id },
    });
    const invitee = await prisma.user.findUnique({
      where: { email: inviteeEmail },
    });
    expect(boundMembership?.userId).toBe(invitee?.id);
    expect(boundMembership?.status).toBe('active');
    expect(boundMembership?.joinedAt).not.toBeNull();

    const acceptedInvitation = await prisma.invitation.findUnique({
      where: { id: invitation.id },
    });
    expect(acceptedInvitation?.status).toBe('accepted');
    expect(acceptedInvitation?.respondedAt).not.toBeNull();

    const retainedShare = await prisma.expenseShare.findUnique({
      where: { id: share.id },
    });
    expect(retainedShare?.membershipId).toBe(pendingMembership.id);
    expect(retainedShare?.amountPiasters).toBe(5000);
  });

  it('resends a new token for a pending account and invalidates the previous unused token', async () => {
    const email = uniqueEmail('Resend').replace('@example.com', '@Example.COM');
    const lowercaseEmail = email.toLowerCase();
    await register(lowercaseEmail);
    const firstToken = rawTokenFromLatestEmail();

    const response = await request(app.getHttpServer())
      .post('/api/auth/resend-verification')
      .send({ email })
      .expect(200);

    expect(response.body).toEqual({
      message:
        'If that email needs confirmation, a new verification email was sent.',
    });
    expect(response.body).not.toHaveProperty('token');
    expect(memoryTransport.sent).toHaveLength(2);
    expect(memoryTransport.sent[1]?.to).toBe(lowercaseEmail);

    const secondToken = rawTokenFromLatestEmail();
    expect(secondToken).not.toBe(firstToken);

    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: firstToken })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: secondToken })
      .expect(200);
  });

  it('returns the generic resend response for an unknown or already active email', async () => {
    const unknown = await request(app.getHttpServer())
      .post('/api/auth/resend-verification')
      .send({ email: uniqueEmail('missing') })
      .expect(200);
    expect(unknown.body).toEqual({
      message:
        'If that email needs confirmation, a new verification email was sent.',
    });
    expect(memoryTransport.sent).toHaveLength(0);

    const email = uniqueEmail('active');
    await register(email);
    const rawToken = rawTokenFromLatestEmail();
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: rawToken })
      .expect(200);
    memoryTransport.sent.length = 0;

    const active = await request(app.getHttpServer())
      .post('/api/auth/resend-verification')
      .send({ email })
      .expect(200);
    expect(active.body).toEqual({
      message:
        'If that email needs confirmation, a new verification email was sent.',
    });
    expect(memoryTransport.sent).toHaveLength(0);
  });

  it('still returns 200 when the resend confirmation email fails after the new token is stored', async () => {
    const email = uniqueEmail('resendfail');
    await register(email);
    memoryTransport.failNextSend = true;

    const response = await request(app.getHttpServer())
      .post('/api/auth/resend-verification')
      .send({ email })
      .expect(200);

    expect(response.body.message).toBe(
      'If that email needs confirmation, a new verification email was sent.',
    );

    const user = await prisma.user.findUnique({ where: { email } });
    const unusedTokens = await prisma.emailToken.findMany({
      where: {
        userId: user?.id,
        type: 'email_verification',
        usedAt: null,
      },
    });
    expect(unusedTokens).toHaveLength(1);
  });

  it('returns VALIDATION_ERROR for an invalid resend body', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/resend-verification')
      .send({ email: 'not-an-email' })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'email' })]),
    );
  });
});
