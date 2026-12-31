import { Injectable, Logger } from '@nestjs/common';
import { logAppEvent } from '../common/app-log.js';
import { DomainError } from '../common/domain-error.js';
import { fromPiasters } from '../common/money.js';
import { PrismaUnitOfWork } from '../prisma/prisma-unit-of-work.js';
import { ExpenseRepository } from '../repositories/expense.repository.js';
import { ExpenseShareRepository } from '../repositories/expense-share.repository.js';
import { MembershipRepository } from '../repositories/membership.repository.js';
import { QattahRepository } from '../repositories/qattah.repository.js';
import { UserRepository } from '../repositories/user.repository.js';

const OPEN_MEMBERSHIP_STATUSES = new Set(['active', 'pending']);

export type CreateQattahResult = {
  id: string;
  name: string;
  description: string | null;
  currency: string;
  ownerId: string;
  createdAt: string;
};

export type QattahListItem = {
  id: string;
  name: string;
  memberCount: number;
  myBalance: string;
  pendingExpenseCount: number;
};

export type QattahListResult = {
  items: QattahListItem[];
};

export type QattahMemberResult = {
  membershipId: string;
  userId: string | null;
  email: string;
  role: 'owner' | 'member';
  status: 'active' | 'pending';
  balance: string;
};

export type QattahDetailResult = {
  id: string;
  name: string;
  description: string | null;
  currency: string;
  ownerId: string;
  members: QattahMemberResult[];
};

@Injectable()
export class QattahsService {
  private readonly logger = new Logger(QattahsService.name);

  constructor(
    private readonly users: UserRepository,
    private readonly qattahs: QattahRepository,
    private readonly memberships: MembershipRepository,
    private readonly expenses: ExpenseRepository,
    private readonly expenseShares: ExpenseShareRepository,
    private readonly unitOfWork: PrismaUnitOfWork,
  ) {}

  async create(
    userId: string,
    name: string,
    description?: string | null,
  ): Promise<CreateQattahResult> {
    const user = await this.requireActiveUser(userId);
    const trimmedName = name.trim();
    const storedDescription = description ?? null;

    const qattah = await this.unitOfWork.runInTransaction(async (tx) => {
      const created = await this.qattahs.create(
        {
          name: trimmedName,
          description: storedDescription,
          currency: 'EGP',
          ownerId: user.id,
        },
        tx,
      );

      await this.memberships.create(
        {
          qattahId: created.id,
          userId: user.id,
          email: user.email,
          role: 'owner',
          status: 'active',
          joinedAt: new Date(),
        },
        tx,
      );

      return created;
    });

    logAppEvent(this.logger, 'qattah.created', {
      qattahId: qattah.id,
      userId: user.id,
      email: user.email,
    });

    return {
      id: qattah.id,
      name: qattah.name,
      description: qattah.description,
      currency: qattah.currency,
      ownerId: qattah.ownerId,
      createdAt: qattah.createdAt.toISOString(),
    };
  }

  async list(userId: string): Promise<QattahListResult> {
    await this.requireActiveUser(userId);

    const activeMemberships = await this.memberships.findActiveByUserId(userId);
    const qattahRows = await this.qattahs.findByIds(
      activeMemberships.map((membership) => membership.qattahId),
    );
    const qattahById = new Map(qattahRows.map((qattah) => [qattah.id, qattah]));

    const items: QattahListItem[] = [];
    for (const membership of activeMemberships) {
      const qattah = qattahById.get(membership.qattahId);
      if (!qattah) {
        continue;
      }

      const members = await this.memberships.findByQattahId(qattah.id);
      const balances = await this.balancesByMembershipId(qattah.id, members);
      items.push({
        id: qattah.id,
        name: qattah.name,
        memberCount: members.filter((member) =>
          OPEN_MEMBERSHIP_STATUSES.has(member.status),
        ).length,
        myBalance: fromPiasters(balances.get(membership.id) ?? 0),
        pendingExpenseCount:
          await this.expenses.countPendingApprovalByQattahId(qattah.id),
      });
    }

    return { items };
  }

  async getById(userId: string, qattahId: string): Promise<QattahDetailResult> {
    await this.requireActiveUser(userId);

    const qattah = await this.qattahs.findById(qattahId);
    const membership = await this.memberships.findActiveByQattahIdAndUserId(
      qattahId,
      userId,
    );

    if (!qattah || !membership) {
      throw new DomainError('QATTAH_NOT_FOUND');
    }

    const allMembers = await this.memberships.findByQattahId(qattah.id);
    const members = allMembers.filter((member) =>
      OPEN_MEMBERSHIP_STATUSES.has(member.status),
    );
    const balances = await this.balancesByMembershipId(qattah.id, allMembers);

    return {
      id: qattah.id,
      name: qattah.name,
      description: qattah.description,
      currency: qattah.currency,
      ownerId: qattah.ownerId,
      members: members.map((member) => ({
        membershipId: member.id,
        userId: member.userId,
        email: member.email,
        role: member.role,
        status: member.status as 'active' | 'pending',
        balance: fromPiasters(balances.get(member.id) ?? 0),
      })),
    };
  }

  private async balancesByMembershipId(
    qattahId: string,
    memberships: Array<{ id: string }>,
  ): Promise<Map<string, number>> {
    const balances = new Map(
      memberships.map((membership) => [membership.id, 0]),
    );
    const approved = await this.expenses.findApprovedByQattahId(qattahId);
    const shares = await this.expenseShares.findByExpenseIds(
      approved.map((expense) => expense.id),
    );

    for (const expense of approved) {
      balances.set(
        expense.paidByMembershipId,
        (balances.get(expense.paidByMembershipId) ?? 0) + expense.amountPiasters,
      );
    }

    for (const share of shares) {
      balances.set(
        share.membershipId,
        (balances.get(share.membershipId) ?? 0) - share.amountPiasters,
      );
    }

    return balances;
  }

  private async requireActiveUser(userId: string) {
    const user = await this.users.findById(userId);

    if (!user || user.status !== 'active') {
      throw new DomainError('UNAUTHORIZED');
    }

    return user;
  }
}
