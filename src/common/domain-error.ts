import {
  ERROR_CATALOG,
  type ErrorCode,
  type ErrorDetail,
} from './error-codes.js';

export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly details?: ErrorDetail[];

  constructor(code: ErrorCode, message?: string, details?: ErrorDetail[]) {
    super(message ?? ERROR_CATALOG[code].message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}
