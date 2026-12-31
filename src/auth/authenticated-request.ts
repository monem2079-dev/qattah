import type { AuthenticatedUser } from './jwt.strategy.js';

export type AuthenticatedRequest = {
  user: AuthenticatedUser;
};
