import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from './app.module.js';
import { PrismaService } from './prisma/prisma.service.js';
import { requireDatabaseUrl } from './require-database-url.js';
import { requireJwtSecret } from './require-jwt-secret.js';
import { requireMailConfig } from './require-mail-config.js';

describe('AppModule', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalSmtpHost = process.env.SMTP_HOST;

  afterEach(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }

    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }

    if (originalSmtpHost === undefined) {
      delete process.env.SMTP_HOST;
    } else {
      process.env.SMTP_HOST = originalSmtpHost;
    }
  });

  it('reads DATABASE_URL from the environment', async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    await moduleFixture.init();

    const configService = moduleFixture.get(ConfigService);
    const prisma = moduleFixture.get(PrismaService);

    expect(requireDatabaseUrl(configService)).toBe(process.env.DATABASE_URL);
    expect(requireJwtSecret(configService)).toBe(process.env.JWT_SECRET);
    expect(requireMailConfig(configService).host).toBe(process.env.SMTP_HOST);
    await expect(prisma.$queryRaw`SELECT 1`).resolves.toBeDefined();
    await moduleFixture.close();
  });

  it('requires DATABASE_URL at startup', async () => {
    delete process.env.DATABASE_URL;

    await expect(
      Test.createTestingModule({
        imports: [AppModule],
      }).compile(),
    ).rejects.toThrow('DATABASE_URL is required');
  });

  it('requires SMTP mail variables at startup', async () => {
    delete process.env.SMTP_HOST;

    await expect(
      Test.createTestingModule({
        imports: [AppModule],
      }).compile(),
    ).rejects.toThrow('SMTP_HOST is required');
  });

  it('requires JWT_SECRET at startup', async () => {
    delete process.env.JWT_SECRET;

    await expect(
      Test.createTestingModule({
        imports: [AppModule],
      }).compile(),
    ).rejects.toThrow('JWT_SECRET is required');
  });
});
