import { ConfigService } from '@nestjs/config';

export function requireJwtSecret(configService: ConfigService): string {
  const jwtSecret = configService.get<string>('JWT_SECRET');

  if (!jwtSecret) {
    throw new Error('JWT_SECRET is required');
  }

  return jwtSecret;
}
