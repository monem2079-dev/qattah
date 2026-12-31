import { createHash, randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify, argon2id } from 'argon2';
import { logAppEvent } from '../common/app-log.js';
import { DomainError } from '../common/domain-error.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaUnitOfWork } from '../prisma/prisma-unit-of-work.js';
import { EmailTokenRepository } from '../repositories/email-token.repository.js';
import { InvitationRepository } from '../repositories/invitation.repository.js';
import { MembershipRepository } from '../repositories/membership.repository.js';
import { UserRepository } from '../repositories/user.repository.js';

const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
const REGISTER_SUCCESS_MESSAGE =
  'Registration received. Check your email to confirm the account.';
const VERIFY_SUCCESS_MESSAGE = 'Email confirmed';
const RESEND_SUCCESS_MESSAGE =
  'If that email needs confirmation, a new verification email was sent.';
const LOGOUT_SUCCESS_MESSAGE = 'Logged out';
const FORGOT_PASSWORD_SUCCESS_MESSAGE =
  'If that email has an account, a password reset email was sent.';
const RESET_PASSWORD_SUCCESS_MESSAGE = 'Password updated';
const JWT_EXPIRES_IN_SECONDS = 604800;

export type RegisterResult = {
  message: string;
  email: string;
};

export type VerifyEmailResult = {
  message: string;
  email: string;
};

export type ResendVerificationResult = {
  message: string;
};

export type LoginResult = {
  token: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: {
    id: string;
    email: string;
    status: 'active';
  };
};

export type CurrentUserResult = {
  id: string;
  email: string;
  status: 'active';
};

export type LogoutResult = {
  message: string;
};

export type ForgotPasswordResult = {
  message: string;
};

export type ResetPasswordResult = {
  message: string;
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly users: UserRepository,
    private readonly emailTokens: EmailTokenRepository,
    private readonly memberships: MembershipRepository,
    private readonly invitations: InvitationRepository,
    private readonly unitOfWork: PrismaUnitOfWork,
    private readonly mail: MailService,
    private readonly jwt: JwtService,
  ) {}

  async register(emailInput: string, password: string): Promise<RegisterResult> {
    const email = emailInput.toLowerCase();
    const passwordHash = await hash(password, { type: argon2id });
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS);

    const user = await this.unitOfWork.runInTransaction(async (tx) => {
      const existing = await this.users.findByEmail(email, tx);
      if (existing) {
        throw new DomainError('EMAIL_ALREADY_REGISTERED');
      }

      const created = await this.users.create(
        {
          email,
          passwordHash,
          status: 'pending_verification',
        },
        tx,
      );

      await this.emailTokens.create(
        {
          userId: created.id,
          type: 'email_verification',
          tokenHash,
          expiresAt,
        },
        tx,
      );

      return created;
    });

    logAppEvent(this.logger, 'account.registered', {
      userId: user.id,
      email: user.email,
    });

    try {
      await this.mail.sendRegistrationConfirmation(email, rawToken);
    } catch {
      // Confirmation send failed after the account was stored. T008 resend retries.
    }

    return {
      message: REGISTER_SUCCESS_MESSAGE,
      email,
    };
  }

  async verifyEmail(rawToken: string): Promise<VerifyEmailResult> {
    try {
      return await this.confirmEmail(rawToken);
    } catch (error) {
      if (
        error instanceof DomainError &&
        (error.code === 'INVALID_TOKEN' || error.code === 'TOKEN_EXPIRED')
      ) {
        logAppEvent(this.logger, 'account.confirmation_failed', {
          code: error.code,
        });
      }
      throw error;
    }
  }

  private async confirmEmail(rawToken: string): Promise<VerifyEmailResult> {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();

    const email = await this.unitOfWork.runInTransaction(async (tx) => {
      const token = await this.emailTokens.findByTokenHash(tokenHash, tx);
      if (
        !token ||
        token.type !== 'email_verification' ||
        token.usedAt !== null
      ) {
        throw new DomainError('INVALID_TOKEN');
      }
      if (token.expiresAt.getTime() <= now.getTime()) {
        throw new DomainError('TOKEN_EXPIRED');
      }

      const user = await this.users.findById(token.userId, tx);
      if (!user) {
        throw new DomainError('INVALID_TOKEN');
      }

      await this.emailTokens.update(token.id, { usedAt: now }, tx);
      await this.users.update(
        user.id,
        {
          status: 'active',
          emailVerifiedAt: now,
        },
        tx,
      );

      const pendingMemberships = await this.memberships.findPendingByEmail(
        user.email,
        tx,
      );

      for (const membership of pendingMemberships) {
        if (membership.userId !== null && membership.userId !== user.id) {
          continue;
        }

        const invitation = await this.invitations.findByMembershipId(
          membership.id,
          tx,
        );
        if (
          invitation &&
          invitation.status === 'pending' &&
          invitation.expiresAt.getTime() <= now.getTime()
        ) {
          continue;
        }

        await this.memberships.update(
          membership.id,
          {
            userId: user.id,
            status: 'active',
            joinedAt: now,
          },
          tx,
        );

        if (invitation) {
          await this.invitations.update(
            invitation.id,
            {
              status: 'accepted',
              respondedAt: now,
            },
            tx,
          );
        }
      }

      return user.email;
    });

    logAppEvent(this.logger, 'account.confirmed', { email });

    return {
      message: VERIFY_SUCCESS_MESSAGE,
      email,
    };
  }

  async resendVerification(
    emailInput: string,
  ): Promise<ResendVerificationResult> {
    const email = emailInput.toLowerCase();
    const user = await this.users.findByEmail(email);

    if (user?.status === 'pending_verification') {
      const rawToken = randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS);
      const now = new Date();

      await this.unitOfWork.runInTransaction(async (tx) => {
        const unusedTokens =
          await this.emailTokens.findUnusedVerificationByUserId(user.id, tx);
        for (const unusedToken of unusedTokens) {
          await this.emailTokens.update(unusedToken.id, { usedAt: now }, tx);
        }

        await this.emailTokens.create(
          {
            userId: user.id,
            type: 'email_verification',
            tokenHash,
            expiresAt,
          },
          tx,
        );
      });

      try {
        await this.mail.sendRegistrationConfirmation(email, rawToken);
      } catch {
        // Confirmation send failed after the new token was stored. The client can resend again.
      }
    }

    return {
      message: RESEND_SUCCESS_MESSAGE,
    };
  }

  async login(emailInput: string, password: string): Promise<LoginResult> {
    const email = emailInput.toLowerCase();
    const user = await this.users.findByEmail(email);

    if (!user) {
      throw new DomainError('INVALID_CREDENTIALS');
    }

    const passwordMatches = await verify(user.passwordHash, password);
    if (!passwordMatches) {
      throw new DomainError('INVALID_CREDENTIALS');
    }

    if (user.status === 'pending_verification') {
      throw new DomainError('EMAIL_NOT_VERIFIED');
    }

    if (user.status !== 'active') {
      throw new DomainError('INVALID_CREDENTIALS');
    }

    const token = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
    });

    return {
      token,
      tokenType: 'Bearer',
      expiresIn: JWT_EXPIRES_IN_SECONDS,
      user: {
        id: user.id,
        email: user.email,
        status: 'active',
      },
    };
  }

  async getCurrentUser(userId: string): Promise<CurrentUserResult> {
    const user = await this.users.findById(userId);

    if (!user || user.status !== 'active') {
      throw new DomainError('UNAUTHORIZED');
    }

    return {
      id: user.id,
      email: user.email,
      status: 'active',
    };
  }

  logout(): LogoutResult {
    return {
      message: LOGOUT_SUCCESS_MESSAGE,
    };
  }

  async forgotPassword(emailInput: string): Promise<ForgotPasswordResult> {
    const email = emailInput.toLowerCase();
    const user = await this.users.findByEmail(email);

    if (user?.status === 'active') {
      const rawToken = randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
      const now = new Date();

      await this.unitOfWork.runInTransaction(async (tx) => {
        const unusedTokens =
          await this.emailTokens.findUnusedPasswordResetByUserId(user.id, tx);
        for (const unusedToken of unusedTokens) {
          await this.emailTokens.update(unusedToken.id, { usedAt: now }, tx);
        }

        await this.emailTokens.create(
          {
            userId: user.id,
            type: 'password_reset',
            tokenHash,
            expiresAt,
          },
          tx,
        );
      });

      try {
        await this.mail.sendPasswordReset(email, rawToken);
      } catch {
        // Reset send failed after the new token was stored. The client can request again.
      }
    }

    return {
      message: FORGOT_PASSWORD_SUCCESS_MESSAGE,
    };
  }

  async resetPassword(
    rawToken: string,
    password: string,
  ): Promise<ResetPasswordResult> {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();
    const passwordHash = await hash(password, { type: argon2id });

    await this.unitOfWork.runInTransaction(async (tx) => {
      const token = await this.emailTokens.findByTokenHash(tokenHash, tx);
      if (!token || token.type !== 'password_reset' || token.usedAt !== null) {
        throw new DomainError('INVALID_TOKEN');
      }
      if (token.expiresAt.getTime() <= now.getTime()) {
        throw new DomainError('TOKEN_EXPIRED');
      }

      const user = await this.users.findById(token.userId, tx);
      if (!user) {
        throw new DomainError('INVALID_TOKEN');
      }

      await this.emailTokens.update(token.id, { usedAt: now }, tx);
      await this.users.update(user.id, { passwordHash }, tx);
    });

    return {
      message: RESET_PASSWORD_SUCCESS_MESSAGE,
    };
  }
}
