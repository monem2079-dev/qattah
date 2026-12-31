import type { Logger } from '@nestjs/common';

export function logAppEvent(
  logger: Logger,
  event: string,
  fields: Record<string, string | null | undefined> = {},
): void {
  const parts = [event];

  for (const [key, value] of Object.entries(fields)) {
    if (value) {
      parts.push(`${key}=${value}`);
    }
  }

  logger.log(parts.join(' '));
}
