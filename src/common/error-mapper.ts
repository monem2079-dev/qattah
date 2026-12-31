import { ERROR_CATALOG } from './error-codes.js';
import { DomainError } from './domain-error.js';
import type { ApiErrorBody } from './api-error.js';

export type MappedApiError = {
  status: number;
  body: ApiErrorBody;
};

export function mapDomainError(error: DomainError): MappedApiError {
  const catalogEntry = ERROR_CATALOG[error.code];
  const body: ApiErrorBody = {
    error: {
      code: error.code,
      message: error.message,
    },
  };

  if (error.details !== undefined) {
    body.error.details = error.details;
  }

  return {
    status: catalogEntry.status,
    body,
  };
}
