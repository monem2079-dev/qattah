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

describe('POST /api/auth/login, GET /api/auth/me, and logout (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwt: JwtService;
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
    jwt = app.get(JwtService);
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

  function decodeJwtPayload(token: string): { sub?: string; email?: string } {
    const payload = token.split('.')[1];
    expect(payload).toBeDefined();
    return JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()) as {
      sub?: string;
      email?: string;
    };
  }

  it('logs in a verified user and returns the PRD 06 body with JWT claims', async () => {
    const email = uniqueEmail('Login');
    const lowercaseEmail = email.toLowerCase();
    await registerAndVerify(lowercaseEmail);

    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'secret123',
      })
      .expect(200);

    expect(response.body.tokenType).toBe('Bearer');
    expect(response.body.expiresIn).toBe(604800);
    expect(response.body.user).toEqual({
      id: expect.any(String),
      email: lowercaseEmail,
      status: 'active',
    });
    expect(typeof response.body.token).toBe('string');

    const payload = decodeJwtPayload(response.body.token as string);
    expect(payload.sub).toBe(response.body.user.id);
    expect(payload.email).toBe(lowercaseEmail);
  });

  it('returns EMAIL_NOT_VERIFIED only after the password matches', async () => {
    const email = uniqueEmail('pending');
    await register(email);

    const unverified = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'secret123',
      })
      .expect(403);

    expect(unverified.body).toEqual({
      error: {
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Login attempted before confirmation',
      },
    });

    const wrongPassword = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'wrong-password',
      })
      .expect(401);

    expect(wrongPassword.body).toEqual({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Login email or password is wrong',
      },
    });
  });

  it('returns INVALID_CREDENTIALS for an unknown email or wrong password', async () => {
    const email = uniqueEmail('creds');
    await registerAndVerify(email);

    const unknown = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: uniqueEmail('missing'),
        password: 'secret123',
      })
      .expect(401);

    expect(unknown.body).toEqual({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Login email or password is wrong',
      },
    });

    const wrongPassword = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'wrong-password',
      })
      .expect(401);

    expect(wrongPassword.body).toEqual({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Login email or password is wrong',
      },
    });
  });

  it('returns VALIDATION_ERROR for an invalid login body', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'not-an-email',
        password: '',
      })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.message).toBe(
      'Request body or params failed validation',
    );
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'email' }),
        expect.objectContaining({ field: 'password' }),
      ]),
    );
  });

  it('returns the current user from the database and accepts logout', async () => {
    const email = uniqueEmail('me');
    await registerAndVerify(email);

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'secret123',
      })
      .expect(200);

    const token = login.body.token as string;
    const userId = login.body.user.id as string;
    const updatedEmail = uniqueEmail('reloaded');
    createdEmails.push(updatedEmail);
    await prisma.user.update({
      where: { id: userId },
      data: { email: updatedEmail },
    });

    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(me.body).toEqual({
      id: userId,
      email: updatedEmail,
      status: 'active',
    });

    const logout = await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(logout.body).toEqual({
      message: 'Logged out',
    });
  });

  it('returns UNAUTHORIZED for missing, invalid, or expired JWTs', async () => {
    const email = uniqueEmail('guard');
    await registerAndVerify(email);
    const user = await prisma.user.findUnique({ where: { email } });
    expect(user).not.toBeNull();

    const missing = await request(app.getHttpServer())
      .get('/api/auth/me')
      .expect(401);

    expect(missing.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    const invalid = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-jwt')
      .expect(401);

    expect(invalid.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    const expiredToken = await jwt.signAsync(
      { sub: user?.id, email },
      { expiresIn: -10 },
    );
    const expired = await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);

    expect(expired.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    const logoutWithoutJwt = await request(app.getHttpServer())
      .post('/api/auth/logout')
      .expect(401);

    expect(logoutWithoutJwt.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });
  });

  it('returns UNAUTHORIZED from /me when the user is missing or not active', async () => {
    const email = uniqueEmail('inactive');
    await registerAndVerify(email);

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'secret123',
      })
      .expect(200);

    const token = login.body.token as string;
    const userId = login.body.user.id as string;

    await prisma.user.update({
      where: { id: userId },
      data: { status: 'pending_verification' },
    });

    const inactive = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    expect(inactive.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });

    await prisma.emailToken.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    createdEmails.length = 0;

    const missingUser = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    expect(missingUser.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Access token missing or invalid',
      },
    });
  });
});
