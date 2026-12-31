import { createHash, randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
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

describe('Invitation expiry (e2e)', () => {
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

  async function markPastDue(invitationId: string): Promise<void> {
    await prisma.invitation.update({
      where: { id: invitationId },
      data: { expiresAt: new Date('2020-01-01T00:00:00.000Z') },
    });
  }

  it('expires a past-due invitation on reject and cleans pending-approval shares', async () => {
    const owner = await createVerifiedUser('expiry-reject-owner');
    const invitee = await createVerifiedUser('expiry-reject-invitee');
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
    const pendingVote = await prisma.expenseVote.create({
      data: {
        expenseId: pendingExpense.id,
        membershipId: ownerMembership!.id,
        expenseVersion: 1,
        decision: 'approved',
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

    await markPastDue(created.invitationId);
    const expiredReject = await request(app.getHttpServer())
      .post(`/api/invitations/${created.invitationId}/reject`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(400);
    expect(expiredReject.body.error.code).toBe('INVITATION_EXPIRED');

    const invitation = await prisma.invitation.findUnique({
      where: { id: created.invitationId },
    });
    const membership = await prisma.membership.findUnique({
      where: { id: pendingMembership!.id },
    });
    expect(invitation?.status).toBe('expired');
    expect(invitation?.respondedAt).toBeNull();
    expect(membership?.status).toBe('expired');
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
    expect(
      await prisma.expenseVote.findUnique({ where: { id: pendingVote.id } }),
    ).not.toBeNull();

    const detail = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(
      (detail.body.members as Array<{ email: string }>).map(
        (member) => member.email,
      ),
    ).not.toContain(invitee.email);

    const listed = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(listed.body.items[0].memberCount).toBe(1);
  });

  it('lets create expire a past-due pending invitation and then invite again', async () => {
    const owner = await createVerifiedUser('expiry-create-owner');
    const qattahId = await createQattah(owner.token);
    const inviteEmail = uniqueEmail('expiry-create');
    const first = await invite(owner.token, qattahId, inviteEmail);
    await markPastDue(first.invitationId);

    const second = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: inviteEmail })
      .expect(201);
    expect(second.body.invitationId).not.toBe(first.invitationId);

    const expired = await prisma.invitation.findUnique({
      where: { id: first.invitationId },
    });
    expect(expired?.status).toBe('expired');
    expect(expired?.respondedAt).toBeNull();
    const oldMembership = await prisma.membership.findUnique({
      where: { id: expired!.membershipId },
    });
    expect(oldMembership?.status).toBe('expired');
  });

  it('keeps verify-email from binding a past-due pending invitation', async () => {
    const owner = await createVerifiedUser('expiry-verify-owner');
    const qattahId = await createQattah(owner.token);
    const inviteEmail = uniqueEmail('expiry-verify');
    const created = await invite(owner.token, qattahId, inviteEmail);
    await markPastDue(created.invitationId);

    await register(inviteEmail);
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: rawTokenFromLatestEmail() })
      .expect(200);

    const invitation = await prisma.invitation.findUnique({
      where: { id: created.invitationId },
    });
    const membership = await prisma.membership.findFirst({
      where: { qattahId, email: inviteEmail },
    });
    expect(invitation?.status).toBe('pending');
    expect(membership?.status).toBe('pending');
    expect(membership?.userId).toBeNull();
  });

  it('does not let an expired invitation token join a user', async () => {
    const owner = await createVerifiedUser('expiry-join-owner');
    const invitee = await createVerifiedUser('expiry-join-invitee');
    const qattahId = await createQattah(owner.token);
    const created = await invite(owner.token, qattahId, invitee.email);
    const rawToken = `join-${randomUUID()}`;
    await prisma.invitation.update({
      where: { id: created.invitationId },
      data: {
        tokenHash: hashToken(rawToken),
        expiresAt: new Date('2020-01-01T00:00:00.000Z'),
      },
    });

    const inspected = await request(app.getHttpServer())
      .get(`/api/invitations/token/${rawToken}`)
      .expect(200);
    expect(inspected.body.status).toBe('expired');

    const accept = await request(app.getHttpServer())
      .post(`/api/invitations/${created.invitationId}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(400);
    expect(accept.body.error.code).toBe('INVITATION_NOT_PENDING');

    const membership = await prisma.membership.findFirst({
      where: { qattahId, email: invitee.email },
    });
    expect(membership?.status).toBe('expired');
  });

  it('expires leftover past-due pending invitations from the daily job', async () => {
    const owner = await createVerifiedUser('expiry-job-owner');
    const invitee = await createVerifiedUser('expiry-job-invitee');
    const qattahId = await createQattah(owner.token);
    const created = await invite(owner.token, qattahId, invitee.email);
    await markPastDue(created.invitationId);

    const job = app.get(InvitationExpiryJob);
    await job.expireLeftoverPendingInvitations();

    const invitation = await prisma.invitation.findUnique({
      where: { id: created.invitationId },
    });
    const membership = await prisma.membership.findFirst({
      where: { qattahId, email: invitee.email },
    });
    expect(invitation?.status).toBe('expired');
    expect(invitation?.respondedAt).toBeNull();
    expect(membership?.status).toBe('expired');
  });
});
