import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './common/configure-app.js';
import { requireDatabaseUrl } from './require-database-url.js';
import { requireJwtSecret } from './require-jwt-secret.js';
import { requireMailConfig } from './require-mail-config.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  requireDatabaseUrl(configService);
  requireJwtSecret(configService);
  requireMailConfig(configService);
  configureApp(app);
  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
