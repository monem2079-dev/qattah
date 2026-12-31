import { createHash, randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { verify } from 'argon2';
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

describe('POST /api/auth/register (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let memoryTransport: MemoryMailTransport;
  const createdEmails: string[] = [];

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

  function rawTokenFromEmail(): string {
    const text = memoryTransport.sent[0]?.text ?? '';
    const match = text.match(/^Token: (.+)$/m);
    expect(match?.[1]).toBeDefined();
    return match?.[1] ?? '';
  }

  it('registers a pending user, stores hashes, and sends the confirmation email', async () => {
    const email = uniqueEmail('Ahmed').replace('@example.com', '@Example.COM');
    const lowercaseEmail = email.toLowerCase();
    createdEmails.push(lowercaseEmail);

    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email,
        password: 'secret123',
        passwordConfirmation: 'secret123',
      })
      .expect(201);

    expect(response.body).toEqual({
      message: 'Registration received. Check your email to confirm the account.',
      email: lowercaseEmail,
    });
    expect(response.body).not.toHaveProperty('password');
    expect(response.body).not.toHaveProperty('passwordHash');
    expect(response.body).not.toHaveProperty('token');
    expect(response.body).not.toHaveProperty('tokenHash');
    expect(response.body).not.toHaveProperty('jwt');

    const user = await prisma.user.findUnique({
      where: { email: lowercaseEmail },
    });
    expect(user).not.toBeNull();
    expect(user?.email).toBe(lowercaseEmail);
    expect(user?.status).toBe('pending_verification');
    expect(user?.name).toBeNull();
    expect(user?.emailVerifiedAt).toBeNull();
    expect(user?.passwordHash).not.toBe('secret123');
    expect(user?.passwordHash.startsWith('$argon2id$')).toBe(true);
    await expect(verify(user?.passwordHash ?? '', 'secret123')).resolves.toBe(
      true,
    );

    expect(memoryTransport.sent).toHaveLength(1);
    expect(memoryTransport.sent[0]?.to).toBe(lowercaseEmail);
    const rawToken = rawTokenFromEmail();
    expect(rawToken).toMatch(/^[0-9a-f]{64}$/);
    expect(memoryTransport.sent[0]?.text).toContain(
      'POST /api/auth/verify-email',
    );

    const token = await prisma.emailToken.findFirst({
      where: { userId: user?.id, type: 'email_verification' },
    });
    expect(token).not.toBeNull();
    expect(token?.tokenHash).toBe(
      createHash('sha256').update(rawToken).digest('hex'),
    );
    expect(token?.tokenHash).not.toBe(rawToken);
    expect(token?.usedAt).toBeNull();
    const expiresAt = token?.expiresAt.getTime() ?? 0;
    const createdAt = token?.createdAt.getTime() ?? 0;
    expect(expiresAt - createdAt).toBeGreaterThanOrEqual(24 * 60 * 60 * 1000 - 5000);
    expect(expiresAt - createdAt).toBeLessThanOrEqual(24 * 60 * 60 * 1000 + 5000);

    const storedTokens = await prisma.emailToken.findMany({
      where: { userId: user?.id },
    });
    expect(storedTokens.map((row) => row.tokenHash)).not.toContain(rawToken);
  });

  it('returns 409 and EMAIL_ALREADY_REGISTERED for a duplicate email', async () => {
    const email = uniqueEmail('duplicate');
    createdEmails.push(email);

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email,
        password: 'secret123',
        passwordConfirmation: 'secret123',
      })
      .expect(201);

    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email: email.toUpperCase(),
        password: 'secret123',
        passwordConfirmation: 'secret123',
      })
      .expect(409);

    expect(response.body).toEqual({
      error: {
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'Registration email is already used',
      },
    });
  });

  it('returns VALIDATION_ERROR for an invalid email, weak password, or mismatched confirmation', async () => {
    const invalidEmail = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email: 'not-an-email',
        password: 'secret123',
        passwordConfirmation: 'secret123',
      })
      .expect(400);

    expect(invalidEmail.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalidEmail.body.error.message).toBe(
      'Request body or params failed validation',
    );
    expect(invalidEmail.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'email' })]),
    );

    const weakPassword = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email: uniqueEmail('weak'),
        password: 'short',
        passwordConfirmation: 'short',
      })
      .expect(400);

    expect(weakPassword.body.error.code).toBe('VALIDATION_ERROR');
    expect(weakPassword.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'password' })]),
    );

    const mismatch = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email: uniqueEmail('mismatch'),
        password: 'secret123',
        passwordConfirmation: 'secret124',
      })
      .expect(400);

    expect(mismatch.body.error.code).toBe('VALIDATION_ERROR');
    expect(mismatch.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'passwordConfirmation' }),
      ]),
    );
  });

  it('still returns 201 when the confirmation email fails after the account is stored', async () => {
    const email = uniqueEmail('mailfail');
    createdEmails.push(email);
    memoryTransport.failNextSend = true;

    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email,
        password: 'secret123',
        passwordConfirmation: 'secret123',
      })
      .expect(201);

    expect(response.body.email).toBe(email);
    expect(memoryTransport.sent).toHaveLength(0);

    const user = await prisma.user.findUnique({ where: { email } });
    expect(user?.status).toBe('pending_verification');
    const token = await prisma.emailToken.findFirst({
      where: { userId: user?.id, type: 'email_verification' },
    });
    expect(token).not.toBeNull();
  });
});
