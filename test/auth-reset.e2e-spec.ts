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

const FORGOT_SUCCESS = {
  message: 'If that email has an account, a password reset email was sent.',
};

describe('POST /api/auth/forgot-password and reset-password (e2e)', () => {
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

  async function registerAndVerify(email: string): Promise<void> {
    await register(email);
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: rawTokenFromLatestEmail() })
      .expect(200);
  }

  it('stores a reset token and emails the raw token for an active account', async () => {
    const email = uniqueEmail('Forgot').replace('@example.com', '@Example.COM');
    const lowercaseEmail = email.toLowerCase();
    await registerAndVerify(lowercaseEmail);
    memoryTransport.sent.length = 0;

    const response = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email })
      .expect(200);

    expect(response.body).toEqual(FORGOT_SUCCESS);
    expect(response.body).not.toHaveProperty('token');
    expect(response.body).not.toHaveProperty('jwt');
    expect(memoryTransport.sent).toHaveLength(1);
    expect(memoryTransport.sent[0]?.to).toBe(lowercaseEmail);
    expect(memoryTransport.sent[0]?.text).toContain(
      'API path: POST /api/auth/reset-password',
    );

    const rawToken = rawTokenFromLatestEmail();
    const stored = await prisma.emailToken.findUnique({
      where: {
        tokenHash: createHash('sha256').update(rawToken).digest('hex'),
      },
    });
    expect(stored?.type).toBe('password_reset');
    expect(stored?.usedAt).toBeNull();
    expect(stored?.tokenHash).not.toBe(rawToken);
    expect(stored?.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(stored?.expiresAt.getTime()).toBeLessThanOrEqual(
      Date.now() + 60 * 60 * 1000 + 5000,
    );
  });

  it('returns the same forgot-password response for unknown or pending emails', async () => {
    const pendingEmail = uniqueEmail('pending');
    await register(pendingEmail);
    memoryTransport.sent.length = 0;

    const pending = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email: pendingEmail })
      .expect(200);

    expect(pending.body).toEqual(FORGOT_SUCCESS);
    expect(memoryTransport.sent).toHaveLength(0);

    const unknown = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email: uniqueEmail('missing') })
      .expect(200);

    expect(unknown.body).toEqual(FORGOT_SUCCESS);
    expect(memoryTransport.sent).toHaveLength(0);
  });

  it('invalidates the previous unused reset token', async () => {
    const email = uniqueEmail('rotate');
    await registerAndVerify(email);
    memoryTransport.sent.length = 0;

    await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email })
      .expect(200);
    const firstToken = rawTokenFromLatestEmail();

    await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email })
      .expect(200);
    const secondToken = rawTokenFromLatestEmail();
    expect(secondToken).not.toBe(firstToken);

    await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({
        token: firstToken,
        password: 'newpass123',
        passwordConfirmation: 'newpass123',
      })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({
        token: secondToken,
        password: 'newpass123',
        passwordConfirmation: 'newpass123',
      })
      .expect(200);
  });

  it('still returns 200 when the reset email fails after the token is stored', async () => {
    const email = uniqueEmail('mailfail');
    await registerAndVerify(email);
    memoryTransport.failNextSend = true;

    const response = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email })
      .expect(200);

    expect(response.body).toEqual(FORGOT_SUCCESS);

    const user = await prisma.user.findUnique({ where: { email } });
    const tokens = await prisma.emailToken.findMany({
      where: { userId: user?.id, type: 'password_reset' },
    });
    expect(tokens).toHaveLength(1);
    expect(tokens[0]?.usedAt).toBeNull();
  });

  it('resets the password, consumes the token, and lets the user log in with the new password', async () => {
    const email = uniqueEmail('reset');
    await registerAndVerify(email);
    memoryTransport.sent.length = 0;

    await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email })
      .expect(200);
    const rawToken = rawTokenFromLatestEmail();

    const response = await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({
        token: rawToken,
        password: 'newpass123',
        passwordConfirmation: 'newpass123',
      })
      .expect(200);

    expect(response.body).toEqual({ message: 'Password updated' });
    expect(response.body).not.toHaveProperty('token');
    expect(response.body).not.toHaveProperty('jwt');

    const stored = await prisma.emailToken.findUnique({
      where: {
        tokenHash: createHash('sha256').update(rawToken).digest('hex'),
      },
    });
    expect(stored?.usedAt).not.toBeNull();

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: 'secret123' })
      .expect(401);

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: 'newpass123' })
      .expect(200);

    expect(login.body.user.email).toBe(email);
    expect(login.body.user.status).toBe('active');
  });

  it('returns INVALID_TOKEN, TOKEN_EXPIRED, and VALIDATION_ERROR with the HTTP error shape', async () => {
    const unknown = await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({
        token: 'unknown-token',
        password: 'newpass123',
        passwordConfirmation: 'newpass123',
      })
      .expect(401);

    expect(unknown.body).toEqual({
      error: {
        code: 'INVALID_TOKEN',
        message: 'Token is missing, unknown, or already used',
      },
    });

    const email = uniqueEmail('expired');
    await registerAndVerify(email);
    memoryTransport.sent.length = 0;
    await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email })
      .expect(200);
    const rawToken = rawTokenFromLatestEmail();
    await prisma.emailToken.update({
      where: {
        tokenHash: createHash('sha256').update(rawToken).digest('hex'),
      },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const expired = await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({
        token: rawToken,
        password: 'newpass123',
        passwordConfirmation: 'newpass123',
      })
      .expect(410);

    expect(expired.body).toEqual({
      error: {
        code: 'TOKEN_EXPIRED',
        message: 'Token lifetime ended',
      },
    });

    const invalidForgot = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email: 'not-an-email' })
      .expect(400);

    expect(invalidForgot.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalidForgot.body.error.message).toBe(
      'Request body or params failed validation',
    );

    const invalidReset = await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({
        token: '',
        password: 'short',
        passwordConfirmation: 'mismatch1',
      })
      .expect(400);

    expect(invalidReset.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalidReset.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'token' }),
        expect.objectContaining({ field: 'password' }),
        expect.objectContaining({ field: 'passwordConfirmation' }),
      ]),
    );
  });
});
