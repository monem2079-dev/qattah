import { ConfigService } from '@nestjs/config';

export function requireDatabaseUrl(configService: ConfigService): string {
  const databaseUrl = configService.get<string>('DATABASE_URL');

  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  return databaseUrl;
}
