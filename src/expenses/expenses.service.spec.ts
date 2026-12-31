import { DomainError } from '../common/domain-error.js';
import {
  calculateEqualSplit,
  validateManualSplit,
} from './expenses.service.js';

function expectDomainError(run: () => unknown, code: DomainError['code']): void {
  expect(run).toThrow(DomainError);
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe(code);
  }
}

describe('equal split calculation', () => {
  it('gives remainder piasters to the first participants in the given order', () => {
    expect(
      calculateEqualSplit(10000, ['ahmed', 'sara', 'mona']),
    ).toEqual([
      { membershipId: 'ahmed', amountPiasters: 3334 },
      { membershipId: 'sara', amountPiasters: 3333 },
      { membershipId: 'mona', amountPiasters: 3333 },
    ]);
  });

  it('assigns the full amount when there is one participant', () => {
    expect(calculateEqualSplit(30000, ['ahmed'])).toEqual([
      { membershipId: 'ahmed', amountPiasters: 30000 },
    ]);
  });

  it('gives two remainder piasters to the first two participants', () => {
    expect(
      calculateEqualSplit(10001, ['first', 'second', 'third']),
    ).toEqual([
      { membershipId: 'first', amountPiasters: 3334 },
      { membershipId: 'second', amountPiasters: 3334 },
      { membershipId: 'third', amountPiasters: 3333 },
    ]);
  });
});

describe('manual split validation', () => {
  const participants = ['ahmed', 'sara', 'mona'];

  it('treats an omitted membership as a zero share', () => {
    expect(
      validateManualSplit(
        10000,
        [
          { membershipId: 'ahmed', amount: '60.00' },
          { membershipId: 'sara', amount: '40.00' },
        ],
        participants,
      ),
    ).toEqual([
      { membershipId: 'ahmed', amountPiasters: 6000 },
      { membershipId: 'sara', amountPiasters: 4000 },
      { membershipId: 'mona', amountPiasters: 0 },
    ]);
  });

  it('rejects a split where every share is zero', () => {
    expectDomainError(
      () =>
        validateManualSplit(
          10000,
          [
            { membershipId: 'ahmed', amount: '0.00' },
            { membershipId: 'sara', amount: '0.00' },
            { membershipId: 'mona', amount: '0.00' },
          ],
          participants,
        ),
      'VALIDATION_ERROR',
    );
  });

  it('rejects a negative share', () => {
    expectDomainError(
      () =>
        validateManualSplit(
          10000,
          [
            { membershipId: 'ahmed', amount: '-1.00' },
            { membershipId: 'sara', amount: '101.00' },
          ],
          participants,
        ),
      'VALIDATION_ERROR',
    );
  });

  it('rejects shares that do not sum to the expense amount', () => {
    expectDomainError(
      () =>
        validateManualSplit(
          10000,
          [
            { membershipId: 'ahmed', amount: '50.00' },
            { membershipId: 'sara', amount: '40.00' },
          ],
          participants,
        ),
      'SPLIT_SUM_MISMATCH',
    );
  });

  it('rejects an unknown membership', () => {
    expectDomainError(
      () =>
        validateManualSplit(
          10000,
          [{ membershipId: 'unknown', amount: '100.00' }],
          participants,
        ),
      'VALIDATION_ERROR',
    );
  });

  it('rejects a duplicate membership', () => {
    expectDomainError(
      () =>
        validateManualSplit(
          10000,
          [
            { membershipId: 'ahmed', amount: '50.00' },
            { membershipId: 'ahmed', amount: '50.00' },
          ],
          participants,
        ),
      'VALIDATION_ERROR',
    );
  });
});
