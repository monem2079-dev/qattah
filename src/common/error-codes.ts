export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'EMAIL_ALREADY_REGISTERED',
  'EMAIL_NOT_VERIFIED',
  'INVALID_CREDENTIALS',
  'INVALID_TOKEN',
  'TOKEN_EXPIRED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'QATTAH_NOT_FOUND',
  'INVITATION_NOT_FOUND',
  'INVITATION_ALREADY_PENDING',
  'ALREADY_MEMBER',
  'CANNOT_INVITE_SELF',
  'INVITATION_EXPIRED',
  'INVITATION_NOT_PENDING',
  'EXPENSE_NOT_FOUND',
  'EXPENSE_NOT_EDITABLE',
  'EXPENSE_NOT_PENDING',
  'ALREADY_VOTED',
  'SPLIT_SUM_MISMATCH',
  'INVALID_PAYER',
  'RATE_LIMITED',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type ErrorDetail = {
  field: string;
  issue: string;
};

export type ErrorCatalogEntry = {
  status: number;
  message: string;
};

export const ERROR_CATALOG: Record<ErrorCode, ErrorCatalogEntry> = {
  VALIDATION_ERROR: {
    status: 400,
    message: 'Request body or params failed validation',
  },
  EMAIL_ALREADY_REGISTERED: {
    status: 409,
    message: 'Registration email is already used',
  },
  EMAIL_NOT_VERIFIED: {
    status: 403,
    message: 'Login attempted before confirmation',
  },
  INVALID_CREDENTIALS: {
    status: 401,
    message: 'Login email or password is wrong',
  },
  INVALID_TOKEN: {
    status: 401,
    message: 'Token is missing, unknown, or already used',
  },
  TOKEN_EXPIRED: {
    status: 410,
    message: 'Token lifetime ended',
  },
  UNAUTHORIZED: {
    status: 401,
    message: 'Access token missing or invalid',
  },
  FORBIDDEN: {
    status: 403,
    message: 'Caller is authenticated but cannot perform the action',
  },
  QATTAH_NOT_FOUND: {
    status: 404,
    message: 'Qattah does not exist or caller is not a full member',
  },
  INVITATION_NOT_FOUND: {
    status: 404,
    message: 'Invitation does not exist or is not visible to the caller',
  },
  INVITATION_ALREADY_PENDING: {
    status: 409,
    message: 'Email already has a pending invitation on this Qattah',
  },
  ALREADY_MEMBER: {
    status: 409,
    message: 'Email is already a full member',
  },
  CANNOT_INVITE_SELF: {
    status: 403,
    message: 'Caller invited their own email',
  },
  INVITATION_EXPIRED: {
    status: 400,
    message: 'Invitation lifetime ended',
  },
  INVITATION_NOT_PENDING: {
    status: 400,
    message: 'Invitation was already accepted, rejected, or expired',
  },
  EXPENSE_NOT_FOUND: {
    status: 404,
    message: 'Expense does not exist or caller cannot see it',
  },
  EXPENSE_NOT_EDITABLE: {
    status: 409,
    message: 'Expense is approved, or caller is not the creator',
  },
  EXPENSE_NOT_PENDING: {
    status: 400,
    message: 'Vote attempted on an expense that is no longer pending',
  },
  ALREADY_VOTED: {
    status: 409,
    message: 'Member already voted on the current expense version',
  },
  SPLIT_SUM_MISMATCH: {
    status: 400,
    message: 'Manual shares do not sum to the expense amount',
  },
  INVALID_PAYER: {
    status: 409,
    message: 'Payer membership is not on this Qattah',
  },
  RATE_LIMITED: {
    status: 429,
    message: 'Too many requests',
  },
};

export function isErrorCode(value: string): value is ErrorCode {
  return (ERROR_CODES as readonly string[]).includes(value);
}
