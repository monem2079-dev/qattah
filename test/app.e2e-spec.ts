import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/common/configure-app.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { requireDatabaseUrl } from './../src/require-database-url.js';
import { requireJwtSecret } from './../src/require-jwt-secret.js';
import { requireMailConfig } from './../src/require-mail-config.js';

describe('AppModule (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    const configService = app.get(ConfigService);
    requireDatabaseUrl(configService);
    requireJwtSecret(configService);
    requireMailConfig(configService);
    configureApp(app);
    await app.init();
  });

  it('starts when DATABASE_URL is set', async () => {
    expect(app.get(ConfigService).get<string>('DATABASE_URL')).toBe(
      process.env.DATABASE_URL,
    );
    expect(app.get(ConfigService).get<string>('SMTP_HOST')).toBe(
      process.env.SMTP_HOST,
    );
    expect(app.get(ConfigService).get<string>('JWT_SECRET')).toBe(
      process.env.JWT_SECRET,
    );
    expect(app.getHttpServer()).toBeDefined();
    await expect(
      app.get(PrismaService).$queryRaw`SELECT 1`,
    ).resolves.toBeDefined();
  });

  afterEach(async () => {
    await app.close();
  });
});
