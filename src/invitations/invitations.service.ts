import { createHash, randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { logAppEvent } from '../common/app-log.js';
import { DomainError } from '../common/domain-error.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaUnitOfWork } from '../prisma/prisma-unit-of-work.js';
import { ExpenseRepository } from '../repositories/expense.repository.js';
import { ExpenseShareRepository } from '../repositories/expense-share.repository.js';
import { InvitationRepository } from '../repositories/invitation.repository.js';
import { MembershipRepository } from '../repositories/membership.repository.js';
import { QattahRepository } from '../repositories/qattah.repository.js';
import { UserRepository } from '../repositories/user.repository.js';

const INVITATION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export type InvitationKind = 'signup_required' | 'existing_user';

export type InvitationResult = {
  invitationId: string;
  qattahId: string;
  email: string;
  kind: InvitationKind;
  status: 'pending';
  expiresAt: string;
};

export type InvitationInspectResult = {
  invitationId: string;
  qattahName: string;
  invitedByEmail: string;
  email: string;
  kind: InvitationKind;
  status: 'pending' | 'accepted' | 'rejected' | 'expired';
  expiresAt: string;
};

export type InvitationListItem = {
  invitationId: string;
  qattahId: string;
  qattahName: string;
  invitedByEmail: string;
  status: 'pending';
  expiresAt: string;
};

export type InvitationListResult = {
  items: InvitationListItem[];
};

export type InvitationAcceptResult = {
  qattahId: string;
};

export type InvitationRejectResult = {
  invitationId: string;
  status: 'rejected';
};

@Injectable()
export class InvitationsService {
  private readonly logger = new Logger(InvitationsService.name);

  constructor(
    private readonly users: UserRepository,
    private readonly qattahs: QattahRepository,
    private readonly memberships: MembershipRepository,
    private readonly invitations: InvitationRepository,
    private readonly expenses: ExpenseRepository,
    private readonly expenseShares: ExpenseShareRepository,
    private readonly unitOfWork: PrismaUnitOfWork,
    private readonly mail: MailService,
  ) {}

  async create(
    userId: string,
    qattahId: string,
    emailInput: string,
  ): Promise<InvitationResult> {
    const caller = await this.requireActiveMember(userId, qattahId);
    const email = emailInput.toLowerCase();

    if (email === caller.email) {
      throw new DomainError('CANNOT_INVITE_SELF');
    }

    const invitee = await this.users.findByEmail(email);
    const kind: InvitationKind =
      invitee?.status === 'active' ? 'existing_user' : 'signup_required';
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

    let expiredInvitation: {
      id: string;
      qattahId: string;
      email: string;
    } | null = null;

    const created = await this.unitOfWork.runInTransaction(async (tx) => {
      const now = new Date();
      const pendingInvitation =
        await this.invitations.findPendingByQattahIdAndEmail(
          qattahId,
          email,
          tx,
        );

      if (
        pendingInvitation &&
        pendingInvitation.expiresAt.getTime() <= now.getTime()
      ) {
        expiredInvitation = await this.expirePendingInvitation(
          pendingInvitation.id,
          tx,
          now,
        );
      }

      const openMembership = await this.memberships.findOpenByQattahIdAndEmail(
        qattahId,
        email,
        tx,
      );
      const remainingPendingInvitation =
        await this.invitations.findPendingByQattahIdAndEmail(
          qattahId,
          email,
          tx,
        );

      if (openMembership?.status === 'active') {
        throw new DomainError('ALREADY_MEMBER');
      }
      if (openMembership?.status === 'pending' || remainingPendingInvitation) {
        throw new DomainError('INVITATION_ALREADY_PENDING');
      }

      const membership = await this.memberships.create(
        {
          qattahId,
          userId: kind === 'existing_user' && invitee ? invitee.id : null,
          email,
          role: 'member',
          status: 'pending',
          invitedBy: caller.id,
        },
        tx,
      );

      return this.invitations.create(
        {
          membershipId: membership.id,
          qattahId,
          email,
          invitedBy: caller.id,
          tokenHash,
          status: 'pending',
          expiresAt,
        },
        tx,
      );
    });

    if (expiredInvitation) {
      this.logInvitationExpired(expiredInvitation);
    }

    logAppEvent(this.logger, 'invitation.created', {
      invitationId: created.id,
      qattahId: created.qattahId,
      email: created.email,
    });

    const qattah = await this.qattahs.findById(qattahId);
    await this.sendInvitationEmail({
      kind,
      email,
      qattahName: qattah?.name ?? '',
      inviterIdentity: caller.name ?? caller.email,
      rawToken,
      invitationId: created.id,
    });

    return this.toResult(created, kind);
  }

  async resend(
    userId: string,
    qattahId: string,
    invitationId: string,
  ): Promise<InvitationResult> {
    const caller = await this.requireActiveMember(userId, qattahId);
    const invitation = await this.invitations.findById(invitationId);

    if (!invitation || invitation.qattahId !== qattahId) {
      throw new DomainError('INVITATION_NOT_FOUND');
    }

    if (invitation.status !== 'pending') {
      throw new DomainError('INVITATION_NOT_PENDING');
    }

    if (invitation.expiresAt.getTime() <= Date.now()) {
      throw new DomainError('INVITATION_EXPIRED');
    }

    const membership = await this.memberships.findById(invitation.membershipId);
    const kind: InvitationKind = membership?.userId
      ? 'existing_user'
      : 'signup_required';
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');

    const updated = await this.invitations.update(invitation.id, { tokenHash });
    const qattah = await this.qattahs.findById(qattahId);

    await this.sendInvitationEmail({
      kind,
      email: invitation.email,
      qattahName: qattah?.name ?? '',
      inviterIdentity: caller.name ?? caller.email,
      rawToken,
      invitationId: invitation.id,
    });

    return this.toResult(updated, kind);
  }

  async inspect(rawToken: string): Promise<InvitationInspectResult> {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const invitation = await this.invitations.findByTokenHash(tokenHash);
    if (!invitation) {
      throw new DomainError('INVITATION_NOT_FOUND');
    }

    let current = invitation;
    if (
      current.status === 'pending' &&
      current.expiresAt.getTime() <= Date.now()
    ) {
      const expiredWrite = await this.unitOfWork.runInTransaction(async (tx) => {
        return this.expirePendingInvitation(current.id, tx, new Date());
      });
      if (expiredWrite) {
        this.logInvitationExpired(expiredWrite);
      }
      const expired = await this.invitations.findById(current.id);
      if (!expired) {
        throw new DomainError('INVITATION_NOT_FOUND');
      }
      current = expired;
    }

    const membership = await this.memberships.findById(current.membershipId);
    const qattah = await this.qattahs.findById(current.qattahId);
    const inviter = await this.users.findById(current.invitedBy);
    if (!membership || !qattah || !inviter) {
      throw new DomainError('INVITATION_NOT_FOUND');
    }

    return {
      invitationId: current.id,
      qattahName: qattah.name,
      invitedByEmail: inviter.email,
      email: current.email,
      kind: membership.userId ? 'existing_user' : 'signup_required',
      status: current.status,
      expiresAt: current.expiresAt.toISOString(),
    };
  }

  async list(userId: string): Promise<InvitationListResult> {
    await this.requireActiveUser(userId);
    const pending =
      await this.invitations.findPendingByMembershipUserId(userId);
    const now = new Date();

    for (const invitation of pending) {
      if (invitation.expiresAt.getTime() <= now.getTime()) {
        const expiredWrite = await this.unitOfWork.runInTransaction(
          async (tx) => {
            return this.expirePendingInvitation(invitation.id, tx, now);
          },
        );
        if (expiredWrite) {
          this.logInvitationExpired(expiredWrite);
        }
      }
    }

    const invitations =
      await this.invitations.findPendingByMembershipUserId(userId);
    const items: InvitationListItem[] = [];

    for (const invitation of invitations) {
      const qattah = await this.qattahs.findById(invitation.qattahId);
      const inviter = await this.users.findById(invitation.invitedBy);
      if (!qattah || !inviter) {
        continue;
      }

      items.push({
        invitationId: invitation.id,
        qattahId: invitation.qattahId,
        qattahName: qattah.name,
        invitedByEmail: inviter.email,
        status: 'pending',
        expiresAt: invitation.expiresAt.toISOString(),
      });
    }

    return { items };
  }

  async accept(
    userId: string,
    invitationId: string,
  ): Promise<InvitationAcceptResult> {
    const caller = await this.requireActiveUser(userId);
    const invitation = await this.requireVisibleInvitation(
      caller.id,
      invitationId,
    );

    const expired = await this.unitOfWork.runInTransaction(async (tx) => {
      const current = await this.requireVisibleInvitation(
        caller.id,
        invitation.id,
        tx,
      );
      const now = new Date();
      if (current.status !== 'pending') {
        throw new DomainError('INVITATION_NOT_PENDING');
      }
      if (current.expiresAt.getTime() <= now.getTime()) {
        return this.expirePendingInvitation(current.id, tx, now);
      }

      await this.invitations.update(
        current.id,
        {
          status: 'accepted',
          respondedAt: now,
        },
        tx,
      );
      await this.memberships.update(
        current.membershipId,
        {
          status: 'active',
          joinedAt: now,
        },
        tx,
      );
      return null;
    });

    if (expired) {
      this.logInvitationExpired(expired);
      throw new DomainError('INVITATION_EXPIRED');
    }

    logAppEvent(this.logger, 'invitation.accepted', {
      invitationId: invitation.id,
      qattahId: invitation.qattahId,
      email: invitation.email,
    });

    return { qattahId: invitation.qattahId };
  }

  async reject(
    userId: string,
    invitationId: string,
  ): Promise<InvitationRejectResult> {
    const caller = await this.requireActiveUser(userId);
    const invitation = await this.requireVisibleInvitation(
      caller.id,
      invitationId,
    );

    const expired = await this.unitOfWork.runInTransaction(async (tx) => {
      const current = await this.requireVisibleInvitation(
        caller.id,
        invitation.id,
        tx,
      );
      const now = new Date();
      if (current.status !== 'pending') {
        throw new DomainError('INVITATION_NOT_PENDING');
      }
      if (current.expiresAt.getTime() <= now.getTime()) {
        return this.expirePendingInvitation(current.id, tx, now);
      }

      await this.invitations.update(
        current.id,
        {
          status: 'rejected',
          respondedAt: now,
        },
        tx,
      );
      await this.memberships.update(
        current.membershipId,
        { status: 'rejected' },
        tx,
      );

      await this.deletePendingApprovalShares(current.membershipId, tx);
      return null;
    });

    if (expired) {
      this.logInvitationExpired(expired);
      throw new DomainError('INVITATION_EXPIRED');
    }

    logAppEvent(this.logger, 'invitation.rejected', {
      invitationId: invitation.id,
      qattahId: invitation.qattahId,
      email: invitation.email,
    });

    return {
      invitationId: invitation.id,
      status: 'rejected',
    };
  }

  async expirePendingPastDue(): Promise<void> {
    const now = new Date();
    const invitations = await this.invitations.findPendingPastExpiresAt(now);

    for (const invitation of invitations) {
      const expiredWrite = await this.unitOfWork.runInTransaction(async (tx) => {
        return this.expirePendingInvitation(invitation.id, tx, now);
      });
      if (expiredWrite) {
        this.logInvitationExpired(expiredWrite);
      }
    }
  }

  private async requireActiveUser(userId: string) {
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'active') {
      throw new DomainError('UNAUTHORIZED');
    }

    return user;
  }

  private async requireVisibleInvitation(
    userId: string,
    invitationId: string,
    tx?: Parameters<InvitationRepository['findById']>[1],
  ) {
    const invitation = await this.invitations.findById(invitationId, tx);
    if (!invitation) {
      throw new DomainError('INVITATION_NOT_FOUND');
    }

    const membership = await this.memberships.findById(
      invitation.membershipId,
      tx,
    );
    if (!membership || membership.userId !== userId) {
      throw new DomainError('INVITATION_NOT_FOUND');
    }

    return invitation;
  }

  private async expirePendingInvitation(
    invitationId: string,
    tx: Parameters<InvitationRepository['findById']>[1],
    now: Date,
  ): Promise<{ id: string; qattahId: string; email: string } | null> {
    const invitation = await this.invitations.findById(invitationId, tx);
    if (
      !invitation ||
      invitation.status !== 'pending' ||
      invitation.expiresAt.getTime() > now.getTime()
    ) {
      return null;
    }

    await this.invitations.update(
      invitation.id,
      { status: 'expired' },
      tx,
    );
    await this.memberships.update(
      invitation.membershipId,
      { status: 'expired' },
      tx,
    );
    await this.deletePendingApprovalShares(invitation.membershipId, tx);

    return {
      id: invitation.id,
      qattahId: invitation.qattahId,
      email: invitation.email,
    };
  }

  private logInvitationExpired(invitation: {
    id: string;
    qattahId: string;
    email: string;
  }): void {
    logAppEvent(this.logger, 'invitation.expired', {
      invitationId: invitation.id,
      qattahId: invitation.qattahId,
      email: invitation.email,
    });
  }

  private async deletePendingApprovalShares(
    membershipId: string,
    tx: Parameters<InvitationRepository['findById']>[1],
  ): Promise<void> {
    const shares = await this.expenseShares.findByMembershipId(
      membershipId,
      tx,
    );
    for (const share of shares) {
      const expense = await this.expenses.findById(share.expenseId, tx);
      if (expense?.status === 'pending_approval') {
        await this.expenseShares.delete(share.id, tx);
      }
    }
  }

  private async requireActiveMember(userId: string, qattahId: string) {
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'active') {
      throw new DomainError('UNAUTHORIZED');
    }

    const qattah = await this.qattahs.findById(qattahId);
    const membership = await this.memberships.findActiveByQattahIdAndUserId(
      qattahId,
      userId,
    );
    if (!qattah || !membership) {
      throw new DomainError('QATTAH_NOT_FOUND');
    }

    return user;
  }

  private async sendInvitationEmail(input: {
    kind: InvitationKind;
    email: string;
    qattahName: string;
    inviterIdentity: string;
    rawToken: string;
    invitationId: string;
  }): Promise<void> {
    try {
      if (input.kind === 'signup_required') {
        await this.mail.sendRegistrationInvitation(
          input.email,
          input.qattahName,
          input.inviterIdentity,
          input.rawToken,
        );
        return;
      }

      await this.mail.sendJoinInvitation(
        input.email,
        input.qattahName,
        input.inviterIdentity,
        input.invitationId,
      );
    } catch {
      // Invitation send failed after the write. The client can call resend.
    }
  }

  private toResult(
    invitation: {
      id: string;
      qattahId: string;
      email: string;
      expiresAt: Date;
    },
    kind: InvitationKind,
  ): InvitationResult {
    return {
      invitationId: invitation.id,
      qattahId: invitation.qattahId,
      email: invitation.email,
      kind,
      status: 'pending',
      expiresAt: invitation.expiresAt.toISOString(),
    };
  }
}
