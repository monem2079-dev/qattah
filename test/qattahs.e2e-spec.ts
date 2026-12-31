import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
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

describe('Qattah create, list, and read (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwt: JwtService;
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
    jwt = app.get(JwtService);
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
    return `${prefix}-${randomUUID()}@example.com`;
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
    const email = uniqueEmail(prefix).toLowerCase();
    await registerAndVerify(email);
    const session = await login(email);
    return { email, ...session };
  }

  it('creates a Qattah, stores the owner membership, and returns the PRD 06 body', async () => {
    const owner = await createVerifiedUser('create');

    const response = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: '  Maadi apartment  ',
        description: 'Shared apartment costs',
      })
      .expect(201);

    createdQattahIds.push(response.body.id as string);

    expect(response.body).toEqual({
      id: expect.any(String),
      name: 'Maadi apartment',
      description: 'Shared apartment costs',
      currency: 'EGP',
      ownerId: owner.userId,
      createdAt: expect.any(String),
    });
    expect(response.body.createdAt).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );

    const membership = await prisma.membership.findFirst({
      where: { qattahId: response.body.id as string, userId: owner.userId },
    });
    expect(membership).toMatchObject({
      email: owner.email,
      role: 'owner',
      status: 'active',
      invitedBy: null,
    });
    expect(membership?.joinedAt).not.toBeNull();
  });

  it('stores a missing description as null', async () => {
    const owner = await createVerifiedUser('nodesc');

    const response = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Maadi apartment' })
      .expect(201);

    createdQattahIds.push(response.body.id as string);
    expect(response.body.description).toBeNull();
  });

  it('lists only the caller Qattahs with zero balances and member counts', async () => {
    const owner = await createVerifiedUser('list-owner');
    const other = await createVerifiedUser('list-other');

    const empty = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(empty.body).toEqual({ items: [] });

    const created = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Maadi apartment' })
      .expect(201);
    createdQattahIds.push(created.body.id as string);

    await prisma.membership.create({
      data: {
        qattahId: created.body.id as string,
        email: `pending-${randomUUID()}@example.com`,
        role: 'member',
        status: 'pending',
        invitedBy: owner.userId,
      },
    });

    const otherCreated = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${other.token}`)
      .send({ name: 'Other ledger' })
      .expect(201);
    createdQattahIds.push(otherCreated.body.id as string);

    const list = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);

    expect(list.body.items).toEqual([
      {
        id: created.body.id,
        name: 'Maadi apartment',
        memberCount: 2,
        myBalance: '0.00',
        pendingExpenseCount: 0,
      },
    ]);
  });

  it('returns Qattah detail with active and pending members', async () => {
    const owner = await createVerifiedUser('detail');

    const created = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'Maadi apartment',
        description: 'Shared apartment costs',
      })
      .expect(201);
    createdQattahIds.push(created.body.id as string);

    const pending = await prisma.membership.create({
      data: {
        qattahId: created.body.id as string,
        email: `mona-${randomUUID()}@example.com`,
        role: 'member',
        status: 'pending',
        invitedBy: owner.userId,
      },
    });
    await prisma.membership.create({
      data: {
        qattahId: created.body.id as string,
        email: `rejected-${randomUUID()}@example.com`,
        role: 'member',
        status: 'rejected',
        invitedBy: owner.userId,
      },
    });

    const detail = await request(app.getHttpServer())
      .get(`/api/qattahs/${created.body.id as string}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);

    expect(detail.body).toMatchObject({
      id: created.body.id,
      name: 'Maadi apartment',
      description: 'Shared apartment costs',
      currency: 'EGP',
      ownerId: owner.userId,
    });
    expect(detail.body.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userId: owner.userId,
          email: owner.email,
          role: 'owner',
          status: 'active',
          balance: '0.00',
        }),
        expect.objectContaining({
          membershipId: pending.id,
          userId: null,
          email: pending.email,
          role: 'member',
          status: 'pending',
          balance: '0.00',
        }),
      ]),
    );
    expect(detail.body.members).toHaveLength(2);
    expect(detail.body.pendingInvitations).toBeUndefined();
  });

  it('returns VALIDATION_ERROR for an invalid create body or qattahId', async () => {
    const owner = await createVerifiedUser('validation');

    const shortName = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: ' A ' })
      .expect(400);
    expect(shortName.body.error.code).toBe('VALIDATION_ERROR');
    expect(shortName.body.error.message).toBe(
      'Request body or params failed validation',
    );

    const missingName = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ description: 'Shared apartment costs' })
      .expect(400);
    expect(missingName.body.error.code).toBe('VALIDATION_ERROR');

    const badId = await request(app.getHttpServer())
      .get('/api/qattahs/not-a-uuid')
      .set('Authorization', `Bearer ${owner.token}`)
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

  it('returns UNAUTHORIZED for a missing or invalid JWT', async () => {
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
      .post('/api/qattahs')
      .set('Authorization', 'Bearer not-a-jwt')
      .send({ name: 'Maadi apartment' })
      .expect(401);
    expect(invalid.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });
  });

  it('returns UNAUTHORIZED when the caller is not active', async () => {
    const owner = await createVerifiedUser('inactive');

    await prisma.user.update({
      where: { id: owner.userId },
      data: { status: 'pending_verification' },
    });

    const response = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(401);

    expect(response.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });
  });

  it('returns QATTAH_NOT_FOUND for a non-member or unknown Qattah', async () => {
    const owner = await createVerifiedUser('owner');
    const stranger = await createVerifiedUser('stranger');

    const created = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Maadi apartment' })
      .expect(201);
    createdQattahIds.push(created.body.id as string);

    const nonMember = await request(app.getHttpServer())
      .get(`/api/qattahs/${created.body.id as string}`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .expect(404);
    expect(nonMember.body).toEqual({
      error: {
        code: 'QATTAH_NOT_FOUND',
        message: 'Qattah does not exist or caller is not a full member',
      },
    });

    const unknown = await request(app.getHttpServer())
      .get(`/api/qattahs/${randomUUID()}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(404);
    expect(unknown.body).toEqual({
      error: {
        code: 'QATTAH_NOT_FOUND',
        message: 'Qattah does not exist or caller is not a full member',
      },
    });
  });

  it('returns UNAUTHORIZED for an expired JWT on a Qattah route', async () => {
    const owner = await createVerifiedUser('expired');
    const expiredToken = await jwt.signAsync(
      { sub: owner.userId, email: owner.email },
      { expiresIn: -10 },
    );

    const response = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);

    expect(response.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });
  });
});
