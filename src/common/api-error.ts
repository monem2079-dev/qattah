import type { ErrorCode, ErrorDetail } from './error-codes.js';

export type ApiErrorBody = {
  error: {
    code: ErrorCode;
    message: string;
    details?: ErrorDetail[];
  };
};
