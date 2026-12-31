import { ConfigService } from '@nestjs/config';

export type MailConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
};

function requireConfigValue(
  configService: ConfigService,
  key: string,
): string {
  const value = configService.get<string>(key);

  if (!value) {
    throw new Error(`${key} is required`);
  }

  return value;
}

export function requireMailConfig(configService: ConfigService): MailConfig {
  const host = requireConfigValue(configService, 'SMTP_HOST');
  const portValue = requireConfigValue(configService, 'SMTP_PORT');
  const user = requireConfigValue(configService, 'SMTP_USER');
  const password = requireConfigValue(configService, 'SMTP_PASSWORD');
  const from = requireConfigValue(configService, 'MAIL_FROM');
  const port = Number(portValue);

  if (!Number.isInteger(port) || port <= 0) {
    throw new Error('SMTP_PORT is required');
  }

  return { host, port, user, password, from };
}
