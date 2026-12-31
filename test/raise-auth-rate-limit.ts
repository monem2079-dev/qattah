import type { TestingModuleBuilder } from '@nestjs/testing';
import { getOptionsToken } from '@nestjs/throttler';

export const RAISED_AUTH_RATE_LIMIT = [
  {
    ttl: 60_000,
    limit: 10_000,
  },
];

export function raiseAuthRateLimitForTests(
  builder: TestingModuleBuilder,
): TestingModuleBuilder {
  return builder
    .overrideProvider(getOptionsToken())
    .useValue(RAISED_AUTH_RATE_LIMIT);
}
