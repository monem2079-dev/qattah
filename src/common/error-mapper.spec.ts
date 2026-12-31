import { ERROR_CATALOG, ERROR_CODES } from './error-codes.js';
import { DomainError } from './domain-error.js';
import { mapDomainError } from './error-mapper.js';

describe('error mapper', () => {
  it('maps every catalog code to its HTTP status and PRD error shape', () => {
    for (const code of ERROR_CODES) {
      const mapped = mapDomainError(new DomainError(code));

      expect(mapped.status).toBe(ERROR_CATALOG[code].status);
      expect(mapped.body).toEqual({
        error: {
          code,
          message: ERROR_CATALOG[code].message,
        },
      });
    }
  });

  it('includes optional validation details', () => {
    const mapped = mapDomainError(
      new DomainError('VALIDATION_ERROR', 'Amount must be greater than zero', [
        { field: 'amount', issue: 'must_be_positive' },
      ]),
    );

    expect(mapped.status).toBe(400);
    expect(mapped.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Amount must be greater than zero',
        details: [{ field: 'amount', issue: 'must_be_positive' }],
      },
    });
  });

  it('does not put an HTTP status on the domain error', () => {
    const error = new DomainError('QATTAH_NOT_FOUND');

    expect(error).not.toHaveProperty('status');
    expect(error.code).toBe('QATTAH_NOT_FOUND');
  });
});
