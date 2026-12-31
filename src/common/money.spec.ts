import { DomainError } from './domain-error.js';
import { fromPiasters, toPiasters } from './money.js';

describe('money conversion', () => {
  it('converts exact two-decimal request amounts to piasters', () => {
    expect(toPiasters('300.00')).toBe(30000);
    expect(toPiasters('0.00')).toBe(0);
    expect(toPiasters('0.05')).toBe(5);
    expect(toPiasters('90.00')).toBe(9000);
  });

  it('rejects request amounts that do not use exactly two decimal places', () => {
    for (const amount of ['300', '300.0', '300.000', '-100.00', '300.00 ']) {
      expect(() => toPiasters(amount)).toThrow(DomainError);
      try {
        toPiasters(amount);
      } catch (error) {
        expect(error).toBeInstanceOf(DomainError);
        expect((error as DomainError).code).toBe('VALIDATION_ERROR');
      }
    }
  });

  it('formats response money with exactly two decimal places', () => {
    expect(fromPiasters(30000)).toBe('300.00');
    expect(fromPiasters(0)).toBe('0.00');
    expect(fromPiasters(5)).toBe('0.05');
    expect(fromPiasters(-10000)).toBe('-100.00');
  });

  it('round-trips request amounts through piasters', () => {
    expect(fromPiasters(toPiasters('300.00'))).toBe('300.00');
    expect(fromPiasters(toPiasters('0.01'))).toBe('0.01');
  });
});
