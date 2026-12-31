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

describe('Invitation inspect, list, accept, and reject (e2e)', () => {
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

  function latestEmailText(): string {
    return memoryTransport.sent.at(-1)?.text ?? '';
  }

  function rawTokenFromLatestEmail(): string {
    const match = latestEmailText().match(/^Token: (.+)$/m);
    expect(match?.[1]).toBeDefined();
    return match?.[1] ?? '';
  }

  function invitationTokenFromLatestEmail(): string {
    const match = latestEmailText().match(/^Invitation token: (.+)$/m);
    expect(match?.[1]).toBeDefined();
    return match?.[1] ?? '';
  }

  function hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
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

  async function registerAndVerify(email: string): Promise<void> {
    await register(email);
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

  async function createQattah(
    token: string,
    name = 'Maadi apartment',
  ): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${token}`)
      .send({ name })
      .expect(201);
    createdQattahIds.push(response.body.id as string);
    return response.body.id as string;
  }

  async function invite(
    ownerToken: string,
    qattahId: string,
    email: string,
  ): Promise<{ invitationId: string; expiresAt: string }> {
    const response = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email })
      .expect(201);

    return {
      invitationId: response.body.invitationId as string,
      expiresAt: response.body.expiresAt as string,
    };
  }

  it('inspects a public signup token by SHA-256 hash and returns invitedByEmail', async () => {
    const owner = await createVerifiedUser('inspect-owner');
    const qattahId = await createQattah(owner.token);
    const inviteEmail = uniqueEmail('inspect-signup');
    const created = await invite(owner.token, qattahId, inviteEmail);
    const rawToken = invitationTokenFromLatestEmail();

    const stored = await prisma.invitation.findUnique({
      where: { id: created.invitationId },
    });
    expect(stored?.tokenHash).toBe(hashToken(rawToken));

    const hashedLookup = await request(app.getHttpServer())
      .get(`/api/invitations/token/${stored?.tokenHash}`)
      .expect(404);
    expect(hashedLookup.body.error.code).toBe('INVITATION_NOT_FOUND');

    const response = await request(app.getHttpServer())
      .get(`/api/invitations/token/${rawToken}`)
      .expect(200);

    expect(response.body).toEqual({
      invitationId: created.invitationId,
      qattahName: 'Maadi apartment',
      invitedByEmail: owner.email,
      email: inviteEmail,
      kind: 'signup_required',
      status: 'pending',
      expiresAt: created.expiresAt,
    });
    expect(response.body.token).toBeUndefined();
    expect(response.body.tokenHash).toBeUndefined();
  });

  it('derives inspect kind from membership user_id and returns closed or past-due status', async () => {
    const owner = await createVerifiedUser('kind-owner');
    const invitee = await createVerifiedUser('kind-invitee');
    const qattahId = await createQattah(owner.token);
    const created = await invite(owner.token, qattahId, invitee.email);
    const rawToken = `existing-${randomUUID()}`;
    await prisma.invitation.update({
      where: { id: created.invitationId },
      data: { tokenHash: hashToken(rawToken) },
    });

    const existing = await request(app.getHttpServer())
      .get(`/api/invitations/token/${rawToken}`)
      .expect(200);
    expect(existing.body.kind).toBe('existing_user');
    expect(existing.body.status).toBe('pending');

    await prisma.invitation.update({
      where: { id: created.invitationId },
      data: { status: 'accepted' },
    });
    const accepted = await request(app.getHttpServer())
      .get(`/api/invitations/token/${rawToken}`)
      .expect(200);
    expect(accepted.body.status).toBe('accepted');

    await prisma.invitation.update({
      where: { id: created.invitationId },
      data: { status: 'rejected' },
    });
    const rejected = await request(app.getHttpServer())
      .get(`/api/invitations/token/${rawToken}`)
      .expect(200);
    expect(rejected.body.status).toBe('rejected');

    await prisma.invitation.update({
      where: { id: created.invitationId },
      data: { status: 'expired' },
    });
    const expired = await request(app.getHttpServer())
      .get(`/api/invitations/token/${rawToken}`)
      .expect(200);
    expect(expired.body.status).toBe('expired');

    await prisma.invitation.update({
      where: { id: created.invitationId },
      data: {
        status: 'pending',
        expiresAt: new Date('2020-01-01T00:00:00.000Z'),
      },
    });
    const pastDue = await request(app.getHttpServer())
      .get(`/api/invitations/token/${rawToken}`)
      .expect(200);
    expect(pastDue.body.status).toBe('expired');
    const expiredRow = await prisma.invitation.findUnique({
      where: { id: created.invitationId },
    });
    expect(expiredRow?.status).toBe('expired');
    expect(expiredRow?.respondedAt).toBeNull();
  });

  it('lists pending invitations bound to the current user and omits past-due rows after expiry', async () => {
    const owner = await createVerifiedUser('list-owner');
    const invitee = await createVerifiedUser('list-invitee');
    const stranger = await createVerifiedUser('list-stranger');
    const qattahId = await createQattah(owner.token);
    const created = await invite(owner.token, qattahId, invitee.email);

    const listed = await request(app.getHttpServer())
      .get('/api/invitations')
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(200);
    expect(listed.body).toEqual({
      items: [
        {
          invitationId: created.invitationId,
          qattahId,
          qattahName: 'Maadi apartment',
          invitedByEmail: owner.email,
          status: 'pending',
          expiresAt: created.expiresAt,
        },
      ],
    });

    const empty = await request(app.getHttpServer())
      .get('/api/invitations')
      .set('Authorization', `Bearer ${stranger.token}`)
      .expect(200);
    expect(empty.body).toEqual({ items: [] });

    await prisma.invitation.update({
      where: { id: created.invitationId },
      data: { expiresAt: new Date('2020-01-01T00:00:00.000Z') },
    });
    const pastDue = await request(app.getHttpServer())
      .get('/api/invitations')
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(200);
    expect(pastDue.body).toEqual({ items: [] });
    const expiredRow = await prisma.invitation.findUnique({
      where: { id: created.invitationId },
    });
    expect(expiredRow?.status).toBe('expired');
  });

  it('accepts an invitation, turns the membership active, and hides it from other callers', async () => {
    const owner = await createVerifiedUser('accept-owner');
    const invitee = await createVerifiedUser('accept-invitee');
    const qattahId = await createQattah(owner.token);
    const created = await invite(owner.token, qattahId, invitee.email);

    const wrongCaller = await request(app.getHttpServer())
      .post(`/api/invitations/${created.invitationId}/accept`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(404);
    expect(wrongCaller.body).toEqual({
      error: {
        code: 'INVITATION_NOT_FOUND',
        message: 'Invitation does not exist or is not visible to the caller',
      },
    });

    const accepted = await request(app.getHttpServer())
      .post(`/api/invitations/${created.invitationId}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(200);
    expect(accepted.body).toEqual({ qattahId });

    const membership = await prisma.membership.findFirst({
      where: { qattahId, email: invitee.email },
    });
    expect(membership?.status).toBe('active');
    expect(membership?.userId).toBe(invitee.userId);
    expect(membership?.joinedAt).not.toBeNull();

    const invitation = await prisma.invitation.findUnique({
      where: { id: created.invitationId },
    });
    expect(invitation?.status).toBe('accepted');
    expect(invitation?.respondedAt).not.toBeNull();
  });

  it('rejects an invitation, keeps the membership row, and deletes pending-approval shares only', async () => {
    const owner = await createVerifiedUser('reject-owner');
    const invitee = await createVerifiedUser('reject-invitee');
    const qattahId = await createQattah(owner.token);
    const created = await invite(owner.token, qattahId, invitee.email);

    const ownerMembership = await prisma.membership.findFirst({
      where: { qattahId, userId: owner.userId },
    });
    const pendingMembership = await prisma.membership.findFirst({
      where: { qattahId, email: invitee.email },
    });
    expect(ownerMembership).not.toBeNull();
    expect(pendingMembership).not.toBeNull();

    const pendingExpense = await prisma.expense.create({
      data: {
        qattahId,
        createdBy: owner.userId,
        paidByMembershipId: ownerMembership!.id,
        description: 'Dinner',
        amountPiasters: 10000,
        expenseDate: new Date('2026-12-31'),
        splitType: 'equal',
        status: 'pending_approval',
      },
    });
    const pendingShare = await prisma.expenseShare.create({
      data: {
        expenseId: pendingExpense.id,
        membershipId: pendingMembership!.id,
        amountPiasters: 5000,
      },
    });
    const approvedExpense = await prisma.expense.create({
      data: {
        qattahId,
        createdBy: owner.userId,
        paidByMembershipId: ownerMembership!.id,
        description: 'Lunch',
        amountPiasters: 8000,
        expenseDate: new Date('2026-12-30'),
        splitType: 'equal',
        status: 'approved',
      },
    });
    const approvedShare = await prisma.expenseShare.create({
      data: {
        expenseId: approvedExpense.id,
        membershipId: pendingMembership!.id,
        amountPiasters: 4000,
      },
    });

    const rejected = await request(app.getHttpServer())
      .post(`/api/invitations/${created.invitationId}/reject`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(200);
    expect(rejected.body).toEqual({
      invitationId: created.invitationId,
      status: 'rejected',
    });

    const membership = await prisma.membership.findUnique({
      where: { id: pendingMembership!.id },
    });
    expect(membership?.status).toBe('rejected');
    const invitation = await prisma.invitation.findUnique({
      where: { id: created.invitationId },
    });
    expect(invitation?.status).toBe('rejected');
    expect(invitation?.respondedAt).not.toBeNull();

    expect(
      await prisma.expenseShare.findUnique({ where: { id: pendingShare.id } }),
    ).toBeNull();
    expect(
      await prisma.expenseShare.findUnique({ where: { id: approvedShare.id } }),
    ).not.toBeNull();
    expect(
      (await prisma.expense.findUnique({ where: { id: pendingExpense.id } }))
        ?.status,
    ).toBe('pending_approval');
  });

  it('keeps a signup invitation unbound and returns accept or reject state errors', async () => {
    const owner = await createVerifiedUser('state-owner');
    const invitee = await createVerifiedUser('state-invitee');
    const qattahId = await createQattah(owner.token);
    const signupEmail = uniqueEmail('state-signup');
    const signup = await invite(owner.token, qattahId, signupEmail);

    const signupAccept = await request(app.getHttpServer())
      .post(`/api/invitations/${signup.invitationId}/accept`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(404);
    expect(signupAccept.body.error.code).toBe('INVITATION_NOT_FOUND');
    const signupMembership = await prisma.membership.findFirst({
      where: { qattahId, email: signupEmail },
    });
    expect(signupMembership?.userId).toBeNull();
    expect(signupMembership?.status).toBe('pending');

    const pending = await invite(owner.token, qattahId, invitee.email);
    await prisma.invitation.update({
      where: { id: pending.invitationId },
      data: { expiresAt: new Date('2020-01-01T00:00:00.000Z') },
    });
    const expiredAccept = await request(app.getHttpServer())
      .post(`/api/invitations/${pending.invitationId}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(400);
    expect(expiredAccept.body.error.code).toBe('INVITATION_EXPIRED');
    const expiredAfterAccept = await prisma.invitation.findUnique({
      where: { id: pending.invitationId },
    });
    expect(expiredAfterAccept?.status).toBe('expired');
    const expiredReject = await request(app.getHttpServer())
      .post(`/api/invitations/${pending.invitationId}/reject`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(400);
    expect(expiredReject.body.error.code).toBe('INVITATION_NOT_PENDING');

    await prisma.invitation.update({
      where: { id: pending.invitationId },
      data: {
        status: 'accepted',
        expiresAt: new Date('2027-01-14T00:00:00.000Z'),
      },
    });
    const closed = await request(app.getHttpServer())
      .post(`/api/invitations/${pending.invitationId}/reject`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(400);
    expect(closed.body.error.code).toBe('INVITATION_NOT_PENDING');
  });

  it('returns VALIDATION_ERROR, UNAUTHORIZED, and the HTTP error shape', async () => {
    const owner = await createVerifiedUser('authz-owner');
    const invitee = await createVerifiedUser('authz-invitee');
    const qattahId = await createQattah(owner.token);
    const created = await invite(owner.token, qattahId, invitee.email);

    const unknown = await request(app.getHttpServer())
      .get('/api/invitations/token/not-a-known-token')
      .expect(404);
    expect(unknown.body.error.code).toBe('INVITATION_NOT_FOUND');

    const badId = await request(app.getHttpServer())
      .post('/api/invitations/not-a-uuid/accept')
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');
    expect(badId.body.error.message).toBe(
      'Request body or params failed validation',
    );

    const missing = await request(app.getHttpServer())
      .get('/api/invitations')
      .expect(401);
    expect(missing.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    const invalid = await request(app.getHttpServer())
      .post(`/api/invitations/${created.invitationId}/accept`)
      .set('Authorization', 'Bearer not-a-jwt')
      .expect(401);
    expect(invalid.body.error.code).toBe('UNAUTHORIZED');

    await prisma.user.update({
      where: { id: invitee.userId },
      data: { status: 'pending_verification' },
    });
    const inactive = await request(app.getHttpServer())
      .get('/api/invitations')
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(401);
    expect(inactive.body.error.code).toBe('UNAUTHORIZED');
  });
});
