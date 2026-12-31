import { DomainError } from './domain-error.js';

const REQUEST_MONEY_PATTERN = /^\d+\.\d{2}$/;

export function toPiasters(amount: string): number {
  if (!REQUEST_MONEY_PATTERN.test(amount)) {
    throw new DomainError('VALIDATION_ERROR', 'Amount must use exactly two decimal places', [
      { field: 'amount', issue: 'must_have_two_decimal_places' },
    ]);
  }

  const [poundsPart, piastersPart] = amount.split('.');
  const pounds = Number(poundsPart);
  const piasters = Number(piastersPart);

  return pounds * 100 + piasters;
}

export function fromPiasters(amountPiasters: number): string {
  if (!Number.isInteger(amountPiasters)) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Piaster amounts must be integers',
      [{ field: 'amount', issue: 'must_be_integer_piasters' }],
    );
  }

  const sign = amountPiasters < 0 ? '-' : '';
  const absolute = Math.abs(amountPiasters);
  const pounds = Math.floor(absolute / 100);
  const piasters = absolute % 100;

  return `${sign}${pounds}.${piasters.toString().padStart(2, '0')}`;
}
