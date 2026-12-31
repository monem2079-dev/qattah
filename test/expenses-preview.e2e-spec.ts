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

describe('Expense preview (e2e)', () => {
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

  it('previews an equal split of 100.00 across 3 participants including a pending membership', async () => {
    const owner = await createVerifiedUser('preview-owner');
    const qattahId = await createQattah(owner.token);
    const ownerId = await ownerMembershipId(qattahId);

    const activeMember = await createVerifiedUser('preview-active');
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
        email: uniqueEmail('preview-pending'),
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

    const response = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses/preview`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ amount: '100.00', splitType: 'equal' })
      .expect(200);

    expect(response.body).toEqual({
      amount: '100.00',
      shares: [
        { membershipId: ownerId, amount: '33.34' },
        { membershipId: activeMembership.id, amount: '33.33' },
        { membershipId: pendingMembership.id, amount: '33.33' },
      ],
    });
    expect(await prisma.expense.count({ where: { qattahId } })).toBe(0);
    expect(
      await prisma.expenseShare.count({
        where: { expense: { qattahId } },
      }),
    ).toBe(0);
    expect(
      await prisma.expenseVote.count({
        where: { expense: { qattahId } },
      }),
    ).toBe(0);
  });

  it('excludes rejected and expired memberships from an equal preview', async () => {
    const owner = await createVerifiedUser('preview-exclude-owner');
    const qattahId = await createQattah(owner.token);
    const ownerId = await ownerMembershipId(qattahId);

    const pendingMembership = await prisma.membership.create({
      data: {
        qattahId,
        email: uniqueEmail('preview-exclude-pending'),
        role: 'member',
        status: 'pending',
        invitedBy: owner.userId,
      },
    });
    await prisma.membership.create({
      data: {
        qattahId,
        email: uniqueEmail('preview-rejected'),
        role: 'member',
        status: 'rejected',
        invitedBy: owner.userId,
      },
    });
    await prisma.membership.create({
      data: {
        qattahId,
        email: uniqueEmail('preview-expired'),
        role: 'member',
        status: 'expired',
        invitedBy: owner.userId,
      },
    });

    const response = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses/preview`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ amount: '100.00', splitType: 'equal' })
      .expect(200);

    expect(response.body.amount).toBe('100.00');
    expect(response.body.shares).toEqual(
      expect.arrayContaining([
        { membershipId: ownerId, amount: '50.00' },
        { membershipId: pendingMembership.id, amount: '50.00' },
      ]),
    );
    expect(response.body.shares).toHaveLength(2);
  });

  it('gives remainder piasters by created_at then id', async () => {
    const owner = await createVerifiedUser('preview-order-owner');
    const qattahId = await createQattah(owner.token);
    const ownerId = await ownerMembershipId(qattahId);
    const sameCreatedAt = new Date('2026-02-01T00:00:00.000Z');

    await prisma.membership.update({
      where: { id: ownerId },
      data: { createdAt: new Date('2026-01-01T00:00:00.000Z') },
    });

    const laterA = await prisma.membership.create({
      data: {
        qattahId,
        email: uniqueEmail('preview-order-a'),
        role: 'member',
        status: 'pending',
        invitedBy: owner.userId,
        createdAt: sameCreatedAt,
      },
    });
    const laterB = await prisma.membership.create({
      data: {
        qattahId,
        email: uniqueEmail('preview-order-b'),
        role: 'member',
        status: 'active',
        invitedBy: owner.userId,
        createdAt: sameCreatedAt,
      },
    });

    const tied = [laterA, laterB].sort((left, right) =>
      left.id.localeCompare(right.id),
    );

    const response = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses/preview`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ amount: '100.01', splitType: 'equal' })
      .expect(200);

    expect(response.body.shares).toEqual([
      { membershipId: ownerId, amount: '33.34' },
      { membershipId: tied[0]?.id, amount: '33.34' },
      { membershipId: tied[1]?.id, amount: '33.33' },
    ]);
  });

  it('returns VALIDATION_ERROR for amount 0.00 or splitType manual', async () => {
    const owner = await createVerifiedUser('preview-validate');
    const qattahId = await createQattah(owner.token);

    const zeroAmount = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses/preview`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ amount: '0.00', splitType: 'equal' })
      .expect(400);
    expect(zeroAmount.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request body or params failed validation',
      },
    });

    const manual = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses/preview`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ amount: '100.00', splitType: 'manual' })
      .expect(400);
    expect(manual.body.error.code).toBe('VALIDATION_ERROR');

    const badId = await request(app.getHttpServer())
      .post('/api/qattahs/not-a-uuid/expenses/preview')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ amount: '100.00', splitType: 'equal' })
      .expect(400);
    expect(badId.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request body or params failed validation',
        details: expect.arrayContaining([
          expect.objectContaining({ field: 'qattahId' }),
        ]),
      },
    });
  });

  it('returns QATTAH_NOT_FOUND for a non-member or unknown Qattah', async () => {
    const owner = await createVerifiedUser('preview-owner-404');
    const stranger = await createVerifiedUser('preview-stranger');
    const qattahId = await createQattah(owner.token);

    const nonMember = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses/preview`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({ amount: '100.00', splitType: 'equal' })
      .expect(404);
    expect(nonMember.body).toEqual({
      error: {
        code: 'QATTAH_NOT_FOUND',
        message: 'Qattah does not exist or caller is not a full member',
      },
    });

    const unknown = await request(app.getHttpServer())
      .post(`/api/qattahs/${randomUUID()}/expenses/preview`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ amount: '100.00', splitType: 'equal' })
      .expect(404);
    expect(unknown.body).toEqual({
      error: {
        code: 'QATTAH_NOT_FOUND',
        message: 'Qattah does not exist or caller is not a full member',
      },
    });
  });

  it('returns UNAUTHORIZED for a missing JWT, invalid JWT, or inactive caller', async () => {
    const owner = await createVerifiedUser('preview-auth');
    const qattahId = await createQattah(owner.token);

    const missing = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses/preview`)
      .send({ amount: '100.00', splitType: 'equal' })
      .expect(401);
    expect(missing.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    const invalid = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses/preview`)
      .set('Authorization', 'Bearer not-a-jwt')
      .send({ amount: '100.00', splitType: 'equal' })
      .expect(401);
    expect(invalid.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    await prisma.user.update({
      where: { id: owner.userId },
      data: { status: 'pending_verification' },
    });

    const inactive = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses/preview`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ amount: '100.00', splitType: 'equal' })
      .expect(401);
    expect(inactive.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });
  });
});
