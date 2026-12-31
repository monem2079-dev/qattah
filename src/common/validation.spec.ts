import 'reflect-metadata';
import { IsString } from 'class-validator';
import { DomainError } from './domain-error.js';
import { createValidationPipe } from './validation.js';

class SampleBody {
  @IsString()
  name!: string;
}

describe('validation', () => {
  const pipe = createValidationPipe();

  it('accepts a valid body', async () => {
    await expect(
      pipe.transform(
        { name: 'Maadi apartment' },
        { type: 'body', metatype: SampleBody },
      ),
    ).resolves.toMatchObject({ name: 'Maadi apartment' });
  });

  it('returns VALIDATION_ERROR for invalid input', async () => {
    try {
      await pipe.transform(
        { name: 12 },
        { type: 'body', metatype: SampleBody },
      );
      throw new Error('expected validation to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      const domainError = error as DomainError;
      expect(domainError.code).toBe('VALIDATION_ERROR');
      expect(domainError.details).toEqual([
        { field: 'name', issue: 'isString' },
      ]);
    }
  });
});
