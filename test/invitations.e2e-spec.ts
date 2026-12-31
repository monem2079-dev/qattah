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

describe('Invitation create and resend (e2e)', () => {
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

  async function login(email: string): Promise<{ token: string; userId: string }> {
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

  it('creates a signup invitation, stores the token hash, and emails the raw token', async () => {
    const owner = await createVerifiedUser('signup-owner');
    const qattahId = await createQattah(owner.token);
    const inviteEmail = uniqueEmail('Mona');

    const response = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: inviteEmail.toUpperCase() })
      .expect(201);

    expect(response.body).toEqual({
      invitationId: expect.any(String),
      qattahId,
      email: inviteEmail,
      kind: 'signup_required',
      status: 'pending',
      expiresAt: expect.any(String),
    });
    expect(response.body.expiresAt).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    expect(response.body.token).toBeUndefined();
    expect(response.body.tokenHash).toBeUndefined();

    const rawToken = invitationTokenFromLatestEmail();
    const invitation = await prisma.invitation.findUnique({
      where: { id: response.body.invitationId as string },
    });
    expect(invitation?.tokenHash).toBe(
      createHash('sha256').update(rawToken).digest('hex'),
    );
    expect(invitation?.email).toBe(inviteEmail);

    const membership = await prisma.membership.findUnique({
      where: { id: invitation?.membershipId },
    });
    expect(membership).toMatchObject({
      email: inviteEmail,
      userId: null,
      role: 'member',
      status: 'pending',
      invitedBy: owner.userId,
      joinedAt: null,
    });
    expect(latestEmailText()).toContain(owner.email);
    expect(latestEmailText()).toContain('Maadi apartment');
    expect(latestEmailText()).toContain('GET /api/invitations/token/:token');
  });

  it('treats a pending_verification account as signup_required', async () => {
    const owner = await createVerifiedUser('pending-owner');
    const qattahId = await createQattah(owner.token);
    const inviteEmail = uniqueEmail('unverified');
    await register(inviteEmail);

    const response = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: inviteEmail })
      .expect(201);

    expect(response.body.kind).toBe('signup_required');
    const membership = await prisma.membership.findFirst({
      where: { qattahId, email: inviteEmail },
    });
    expect(membership?.userId).toBeNull();
    expect(latestEmailText()).toContain('Invitation token:');
  });

  it('creates an existing_user invitation and emails the invitation id', async () => {
    const owner = await createVerifiedUser('join-owner');
    const invitee = await createVerifiedUser('join-invitee');
    const qattahId = await createQattah(owner.token);

    const response = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: invitee.email })
      .expect(201);

    expect(response.body).toMatchObject({
      qattahId,
      email: invitee.email,
      kind: 'existing_user',
      status: 'pending',
    });

    const membership = await prisma.membership.findFirst({
      where: { qattahId, email: invitee.email },
    });
    expect(membership?.userId).toBe(invitee.userId);
    expect(latestEmailText()).toContain(
      `Invitation id: ${response.body.invitationId as string}`,
    );
    expect(latestEmailText()).toContain(
      'POST /api/invitations/:invitationId/accept',
    );
  });

  it('rejects self-invite, duplicates, and allows re-invite after rejected or expired', async () => {
    const owner = await createVerifiedUser('dup-owner');
    const member = await createVerifiedUser('dup-member');
    const qattahId = await createQattah(owner.token);

    const selfInvite = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: owner.email })
      .expect(403);
    expect(selfInvite.body.error.code).toBe('CANNOT_INVITE_SELF');

    await prisma.membership.create({
      data: {
        qattahId,
        userId: member.userId,
        email: member.email,
        role: 'member',
        status: 'active',
        invitedBy: owner.userId,
        joinedAt: new Date(),
      },
    });

    const alreadyMember = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: member.email })
      .expect(409);
    expect(alreadyMember.body.error.code).toBe('ALREADY_MEMBER');

    const pendingEmail = uniqueEmail('pending');
    const firstInvite = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: pendingEmail })
      .expect(201);

    const duplicate = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: pendingEmail })
      .expect(409);
    expect(duplicate.body.error.code).toBe('INVITATION_ALREADY_PENDING');

    await prisma.invitation.update({
      where: { id: firstInvite.body.invitationId as string },
      data: { status: 'rejected' },
    });
    await prisma.membership.updateMany({
      where: { qattahId, email: pendingEmail },
      data: { status: 'rejected' },
    });

    const reinviteRejected = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: pendingEmail })
      .expect(201);
    expect(reinviteRejected.body.email).toBe(pendingEmail);

    const expiredEmail = uniqueEmail('expired');
    const expiredInvite = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: expiredEmail })
      .expect(201);
    await prisma.invitation.update({
      where: { id: expiredInvite.body.invitationId as string },
      data: { status: 'expired' },
    });
    await prisma.membership.updateMany({
      where: { qattahId, email: expiredEmail },
      data: { status: 'expired' },
    });

    const reinviteExpired = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: expiredEmail })
      .expect(201);
    expect(reinviteExpired.body.email).toBe(expiredEmail);
  });

  it('returns QATTAH_NOT_FOUND for a non-member or unknown Qattah', async () => {
    const owner = await createVerifiedUser('nf-owner');
    const stranger = await createVerifiedUser('nf-stranger');
    const qattahId = await createQattah(owner.token);

    const nonMember = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({ email: uniqueEmail('someone') })
      .expect(404);
    expect(nonMember.body).toEqual({
      error: {
        code: 'QATTAH_NOT_FOUND',
        message: 'Qattah does not exist or caller is not a full member',
      },
    });

    const unknown = await request(app.getHttpServer())
      .post(`/api/qattahs/${randomUUID()}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: uniqueEmail('someone') })
      .expect(404);
    expect(unknown.body.error.code).toBe('QATTAH_NOT_FOUND');
  });

  it('lets an active member resend, rotates the token hash, and keeps expiresAt', async () => {
    const owner = await createVerifiedUser('resend-owner');
    const member = await createVerifiedUser('resend-member');
    const qattahId = await createQattah(owner.token);
    await prisma.membership.create({
      data: {
        qattahId,
        userId: member.userId,
        email: member.email,
        role: 'member',
        status: 'active',
        invitedBy: owner.userId,
        joinedAt: new Date(),
      },
    });

    const inviteEmail = uniqueEmail('resend-target');
    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: inviteEmail })
      .expect(201);

    const firstToken = invitationTokenFromLatestEmail();
    const before = await prisma.invitation.findUnique({
      where: { id: created.body.invitationId as string },
    });

    const resent = await request(app.getHttpServer())
      .post(
        `/api/qattahs/${qattahId}/invitations/${created.body.invitationId as string}/resend`,
      )
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);

    expect(resent.body).toEqual({
      invitationId: created.body.invitationId,
      qattahId,
      email: inviteEmail,
      kind: 'signup_required',
      status: 'pending',
      expiresAt: created.body.expiresAt,
    });

    const secondToken = invitationTokenFromLatestEmail();
    expect(secondToken).not.toBe(firstToken);
    const after = await prisma.invitation.findUnique({
      where: { id: created.body.invitationId as string },
    });
    expect(after?.tokenHash).toBe(
      createHash('sha256').update(secondToken).digest('hex'),
    );
    expect(after?.tokenHash).not.toBe(before?.tokenHash);
    expect(after?.expiresAt.toISOString()).toBe(
      before?.expiresAt.toISOString(),
    );
  });

  it('returns invitation resend errors for expired, closed, and unknown invitations', async () => {
    const owner = await createVerifiedUser('resend-err');
    const qattahId = await createQattah(owner.token);
    const otherQattahId = await createQattah(owner.token, 'Other ledger');

    const pending = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: uniqueEmail('late') })
      .expect(201);
    await prisma.invitation.update({
      where: { id: pending.body.invitationId as string },
      data: { expiresAt: new Date('2020-01-01T00:00:00.000Z') },
    });

    const expired = await request(app.getHttpServer())
      .post(
        `/api/qattahs/${qattahId}/invitations/${pending.body.invitationId as string}/resend`,
      )
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(400);
    expect(expired.body.error.code).toBe('INVITATION_EXPIRED');
    const stillPending = await prisma.invitation.findUnique({
      where: { id: pending.body.invitationId as string },
    });
    expect(stillPending?.status).toBe('pending');

    const closed = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: uniqueEmail('closed') })
      .expect(201);
    await prisma.invitation.update({
      where: { id: closed.body.invitationId as string },
      data: { status: 'accepted' },
    });

    const notPending = await request(app.getHttpServer())
      .post(
        `/api/qattahs/${qattahId}/invitations/${closed.body.invitationId as string}/resend`,
      )
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(400);
    expect(notPending.body.error.code).toBe('INVITATION_NOT_PENDING');

    const unknown = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations/${randomUUID()}/resend`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(404);
    expect(unknown.body.error.code).toBe('INVITATION_NOT_FOUND');

    const wrongQattah = await request(app.getHttpServer())
      .post(
        `/api/qattahs/${otherQattahId}/invitations/${closed.body.invitationId as string}/resend`,
      )
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(404);
    expect(wrongQattah.body.error.code).toBe('INVITATION_NOT_FOUND');
  });

  it('still returns success when create or resend mail fails', async () => {
    const owner = await createVerifiedUser('mailfail');
    const qattahId = await createQattah(owner.token);

    memoryTransport.failNextSend = true;
    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: uniqueEmail('mailfail-target') })
      .expect(201);
    expect(created.body.status).toBe('pending');

    memoryTransport.failNextSend = true;
    const resent = await request(app.getHttpServer())
      .post(
        `/api/qattahs/${qattahId}/invitations/${created.body.invitationId as string}/resend`,
      )
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(resent.body.invitationId).toBe(created.body.invitationId);
  });

  it('returns VALIDATION_ERROR, UNAUTHORIZED, and the HTTP error shape', async () => {
    const owner = await createVerifiedUser('authz');
    const qattahId = await createQattah(owner.token);

    const invalidBody = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: 'not-an-email' })
      .expect(400);
    expect(invalidBody.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalidBody.body.error.message).toBe(
      'Request body or params failed validation',
    );

    const badQattahId = await request(app.getHttpServer())
      .post('/api/qattahs/not-a-uuid/invitations')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: uniqueEmail('bad-id') })
      .expect(400);
    expect(badQattahId.body.error.code).toBe('VALIDATION_ERROR');

    const badInvitationId = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations/not-a-uuid/resend`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(400);
    expect(badInvitationId.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .send({ email: uniqueEmail('missing-jwt') })
      .expect(401);
    expect(missing.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    const invalid = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', 'Bearer not-a-jwt')
      .send({ email: uniqueEmail('invalid-jwt') })
      .expect(401);
    expect(invalid.body.error.code).toBe('UNAUTHORIZED');

    await prisma.user.update({
      where: { id: owner.userId },
      data: { status: 'pending_verification' },
    });
    const inactive = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: uniqueEmail('inactive') })
      .expect(401);
    expect(inactive.body.error.code).toBe('UNAUTHORIZED');
  });
});
