import { Injectable, Logger } from '@nestjs/common';
import { logAppEvent } from '../common/app-log.js';
import { DomainError } from '../common/domain-error.js';
import { fromPiasters, toPiasters } from '../common/money.js';
import { PrismaUnitOfWork } from '../prisma/prisma-unit-of-work.js';
import { ExpenseRepository } from '../repositories/expense.repository.js';
import { ExpenseShareRepository } from '../repositories/expense-share.repository.js';
import { ExpenseVoteRepository } from '../repositories/expense-vote.repository.js';
import { MembershipRepository } from '../repositories/membership.repository.js';
import { QattahRepository } from '../repositories/qattah.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import type { CreateExpenseShareDto } from './create-expense.dto.js';

export type EqualSplitShare = {
  membershipId: string;
  amountPiasters: number;
};

export type ManualShareInput = {
  membershipId: string;
  amount: string;
};

export type PreviewExpenseResult = {
  amount: string;
  shares: Array<{
    membershipId: string;
    amount: string;
  }>;
};

export type ExpenseShareResult = {
  membershipId: string;
  amount: string;
};

export type ExpenseVoteResult = {
  membershipId: string;
  decision: 'approved' | 'rejected';
  automatic: boolean;
};

export type ExpenseDetailResult = {
  id: string;
  qattahId: string;
  description: string;
  amount: string;
  currency: string;
  expenseDate: string;
  splitType: 'equal' | 'manual';
  status: 'pending_approval' | 'approved' | 'rejected';
  version: number;
  paidByMembershipId: string;
  createdBy: string;
  shares: ExpenseShareResult[];
  votes: ExpenseVoteResult[];
};

export type ExpenseListItem = {
  id: string;
  description: string;
  amount: string;
  currency: string;
  expenseDate: string;
  splitType: 'equal' | 'manual';
  status: 'pending_approval' | 'approved' | 'rejected';
  version: number;
  paidByMembershipId: string;
  createdBy: string;
};

export type ExpenseListResult = {
  items: ExpenseListItem[];
};

export type CreateExpenseInput = {
  description: string;
  amount: string;
  expenseDate: string;
  splitType: string;
  paidByMembershipId?: string;
  shares?: CreateExpenseShareDto[];
};

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const OPEN_PAYER_STATUSES = new Set(['active', 'pending']);

type ExpenseRecord = {
  id: string;
  qattahId: string;
  createdBy: string;
  paidByMembershipId: string;
  description: string;
  amountPiasters: number;
  expenseDate: Date;
  splitType: 'equal' | 'manual';
  status: 'pending_approval' | 'approved' | 'rejected';
  version: number;
};

type ExpenseShareRecord = {
  membershipId: string;
  amountPiasters: number;
};

type ExpenseVoteRecord = {
  membershipId: string;
  decision: 'approved' | 'rejected';
};

type MembershipRecord = {
  id: string;
  userId: string | null;
  createdAt: Date;
};

type QattahRecord = {
  currency: string;
};

export function calculateEqualSplit(
  amountPiasters: number,
  participantIds: string[],
): EqualSplitShare[] {
  const participantCount = participantIds.length;
  const base = Math.floor(amountPiasters / participantCount);
  const remainder = amountPiasters % participantCount;

  return participantIds.map((membershipId, index) => ({
    membershipId,
    amountPiasters: index < remainder ? base + 1 : base,
  }));
}

export function validateManualSplit(
  amountPiasters: number,
  shares: ManualShareInput[],
  participantIds: string[],
): EqualSplitShare[] {
  const participantIdSet = new Set(participantIds);
  const seen = new Set<string>();
  const amounts = new Map<string, number>();

  for (const share of shares) {
    if (seen.has(share.membershipId)) {
      throw new DomainError('VALIDATION_ERROR');
    }
    seen.add(share.membershipId);

    if (!participantIdSet.has(share.membershipId)) {
      throw new DomainError('VALIDATION_ERROR');
    }

    const sharePiasters = toPiasters(share.amount);
    if (sharePiasters < 0) {
      throw new DomainError('VALIDATION_ERROR');
    }
    amounts.set(share.membershipId, sharePiasters);
  }

  const completed = participantIds.map((membershipId) => ({
    membershipId,
    amountPiasters: amounts.get(membershipId) ?? 0,
  }));

  if (!completed.some((share) => share.amountPiasters > 0)) {
    throw new DomainError('VALIDATION_ERROR');
  }

  const sum = completed.reduce(
    (total, share) => total + share.amountPiasters,
    0,
  );
  if (sum !== amountPiasters) {
    throw new DomainError('SPLIT_SUM_MISMATCH');
  }

  return completed;
}

function isIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) {
    return false;
  }

  const [yearPart, monthPart, dayPart] = value.split('-');
  const year = Number(yearPart);
  const month = Number(monthPart);
  const day = Number(dayPart);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function formatExpenseDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

@Injectable()
export class ExpensesService {
  private readonly logger = new Logger(ExpensesService.name);

  constructor(
    private readonly users: UserRepository,
    private readonly qattahs: QattahRepository,
    private readonly memberships: MembershipRepository,
    private readonly expenses: ExpenseRepository,
    private readonly expenseShares: ExpenseShareRepository,
    private readonly expenseVotes: ExpenseVoteRepository,
    private readonly unitOfWork: PrismaUnitOfWork,
  ) {}

  async preview(
    userId: string,
    qattahId: string,
    amount: string,
    splitType: string,
  ): Promise<PreviewExpenseResult> {
    await this.requireActiveUser(userId);
    await this.requireActiveMember(userId, qattahId);

    if (splitType !== 'equal') {
      throw new DomainError('VALIDATION_ERROR');
    }

    const amountPiasters = toPiasters(amount);
    if (amountPiasters <= 0) {
      throw new DomainError('VALIDATION_ERROR');
    }

    const participants =
      await this.memberships.findOpenByQattahIdOrdered(qattahId);
    const shares = calculateEqualSplit(
      amountPiasters,
      participants.map((membership) => membership.id),
    );

    return {
      amount: fromPiasters(amountPiasters),
      shares: shares.map((share) => ({
        membershipId: share.membershipId,
        amount: fromPiasters(share.amountPiasters),
      })),
    };
  }

  async create(
    userId: string,
    qattahId: string,
    input: CreateExpenseInput,
  ): Promise<ExpenseDetailResult> {
    const user = await this.requireActiveUser(userId);
    const callerMembership = await this.requireActiveMember(userId, qattahId);
    const qattah = await this.qattahs.findById(qattahId);
    if (!qattah) {
      throw new DomainError('QATTAH_NOT_FOUND');
    }

    const description = input.description.trim();
    if (description.length < 1 || description.length > 200) {
      throw new DomainError('VALIDATION_ERROR');
    }

    if (!isIsoDate(input.expenseDate)) {
      throw new DomainError('VALIDATION_ERROR');
    }

    if (input.splitType !== 'equal' && input.splitType !== 'manual') {
      throw new DomainError('VALIDATION_ERROR');
    }
    const splitType = input.splitType;

    if (splitType === 'equal' && input.shares !== undefined) {
      throw new DomainError('VALIDATION_ERROR');
    }

    if (splitType === 'manual' && input.shares === undefined) {
      throw new DomainError('VALIDATION_ERROR');
    }

    const amountPiasters = toPiasters(input.amount);
    if (amountPiasters <= 0) {
      throw new DomainError('VALIDATION_ERROR');
    }

    const payerMembershipId = await this.resolvePayerMembershipId(
      qattahId,
      callerMembership.id,
      input.paidByMembershipId,
    );

    const created = await this.unitOfWork.runInTransaction(async (tx) => {
      const participants = await this.memberships.findOpenByQattahIdOrdered(
        qattahId,
        tx,
      );
      const participantIds = participants.map((membership) => membership.id);
      const shares =
        splitType === 'equal'
          ? calculateEqualSplit(amountPiasters, participantIds)
          : validateManualSplit(
              amountPiasters,
              input.shares ?? [],
              participantIds,
            );

      const expense = await this.expenses.create(
        {
          qattahId,
          createdBy: user.id,
          paidByMembershipId: payerMembershipId,
          description,
          amountPiasters,
          expenseDate: new Date(`${input.expenseDate}T00:00:00.000Z`),
          splitType,
          status: 'pending_approval',
          version: 1,
        },
        tx,
      );

      for (const share of shares) {
        await this.expenseShares.create(
          {
            expenseId: expense.id,
            membershipId: share.membershipId,
            amountPiasters: share.amountPiasters,
          },
          tx,
        );
      }

      await this.expenseVotes.create(
        {
          expenseId: expense.id,
          membershipId: callerMembership.id,
          expenseVersion: 1,
          decision: 'approved',
        },
        tx,
      );

      const activeMembers = participants.filter(
        (membership) => membership.status === 'active',
      );
      const currentVotes = await this.expenseVotes.findByExpenseIdAndVersion(
        expense.id,
        1,
        tx,
      );
      const approvedVotes = currentVotes.filter(
        (vote) => vote.decision === 'approved',
      );
      const hasRejectedVote = currentVotes.some(
        (vote) => vote.decision === 'rejected',
      );

      if (!hasRejectedVote && approvedVotes.length === activeMembers.length) {
        return this.expenses.update(expense.id, { status: 'approved' }, tx);
      }

      return expense;
    });

    logAppEvent(this.logger, 'expense.created', {
      expenseId: created.id,
      qattahId: created.qattahId,
      email: user.email,
    });

    return this.toDetail(created, qattah);
  }

  async list(userId: string, qattahId: string): Promise<ExpenseListResult> {
    await this.requireActiveUser(userId);
    await this.requireActiveMember(userId, qattahId);

    const qattah = await this.qattahs.findById(qattahId);
    if (!qattah) {
      throw new DomainError('QATTAH_NOT_FOUND');
    }

    const expenses = await this.expenses.findByQattahIdOrdered(qattahId);
    return {
      items: expenses.map((expense) => this.toListItem(expense, qattah)),
    };
  }

  async vote(
    userId: string,
    expenseId: string,
    decision: 'approved' | 'rejected',
  ): Promise<ExpenseDetailResult> {
    const user = await this.requireActiveUser(userId);

    const existing = await this.expenses.findById(expenseId);
    if (!existing) {
      throw new DomainError('EXPENSE_NOT_FOUND');
    }

    const caller = await this.memberships.findActiveByQattahIdAndUserId(
      existing.qattahId,
      userId,
    );
    if (!caller) {
      throw new DomainError('EXPENSE_NOT_FOUND');
    }

    const updated = await this.unitOfWork.runInTransaction(async (tx) => {
      await this.expenses.lockById(existing.id, tx);
      const locked = await this.expenses.findById(existing.id, tx);
      if (!locked) {
        throw new DomainError('EXPENSE_NOT_FOUND');
      }
      if (locked.status !== 'pending_approval') {
        throw new DomainError('EXPENSE_NOT_PENDING');
      }

      const currentCaller =
        await this.memberships.findActiveByQattahIdAndUserId(
          locked.qattahId,
          userId,
          tx,
        );
      if (!currentCaller) {
        throw new DomainError('EXPENSE_NOT_FOUND');
      }

      const currentVotes = await this.expenseVotes.findByExpenseIdAndVersion(
        locked.id,
        locked.version,
        tx,
      );
      if (
        currentVotes.some((vote) => vote.membershipId === currentCaller.id)
      ) {
        throw new DomainError('ALREADY_VOTED');
      }

      await this.expenseVotes.create(
        {
          expenseId: locked.id,
          membershipId: currentCaller.id,
          expenseVersion: locked.version,
          decision,
        },
        tx,
      );

      if (decision === 'rejected') {
        return this.expenses.update(locked.id, { status: 'rejected' }, tx);
      }

      const members = await this.memberships.findByQattahId(locked.qattahId, tx);
      const activeMembers = members.filter(
        (membership) => membership.status === 'active',
      );
      const votes = await this.expenseVotes.findByExpenseIdAndVersion(
        locked.id,
        locked.version,
        tx,
      );
      const approvedIds = new Set(
        votes
          .filter((vote) => vote.decision === 'approved')
          .map((vote) => vote.membershipId),
      );
      const hasRejectedVote = votes.some(
        (vote) => vote.decision === 'rejected',
      );

      if (
        !hasRejectedVote &&
        activeMembers.every((membership) => approvedIds.has(membership.id))
      ) {
        return this.expenses.update(locked.id, { status: 'approved' }, tx);
      }

      return locked;
    });

    const qattah = await this.qattahs.findById(updated.qattahId);
    if (!qattah) {
      throw new DomainError('EXPENSE_NOT_FOUND');
    }

    logAppEvent(
      this.logger,
      decision === 'approved' ? 'expense.approved' : 'expense.rejected',
      {
        expenseId: updated.id,
        qattahId: updated.qattahId,
        email: user.email,
      },
    );

    return this.toDetail(updated, qattah);
  }

  async edit(
    userId: string,
    expenseId: string,
    input: CreateExpenseInput,
  ): Promise<ExpenseDetailResult> {
    const user = await this.requireActiveUser(userId);

    const existing = await this.expenses.findById(expenseId);
    if (!existing) {
      throw new DomainError('EXPENSE_NOT_FOUND');
    }

    const caller = await this.memberships.findActiveByQattahIdAndUserId(
      existing.qattahId,
      userId,
    );
    if (!caller) {
      throw new DomainError('EXPENSE_NOT_FOUND');
    }

    if (existing.createdBy !== userId) {
      throw new DomainError('EXPENSE_NOT_EDITABLE');
    }

    if (existing.status === 'approved') {
      throw new DomainError('EXPENSE_NOT_EDITABLE');
    }

    const description = input.description.trim();
    if (description.length < 1 || description.length > 200) {
      throw new DomainError('VALIDATION_ERROR');
    }

    if (!isIsoDate(input.expenseDate)) {
      throw new DomainError('VALIDATION_ERROR');
    }

    if (input.splitType !== 'equal' && input.splitType !== 'manual') {
      throw new DomainError('VALIDATION_ERROR');
    }
    const splitType = input.splitType;

    if (splitType === 'equal' && input.shares !== undefined) {
      throw new DomainError('VALIDATION_ERROR');
    }

    if (splitType === 'manual' && input.shares === undefined) {
      throw new DomainError('VALIDATION_ERROR');
    }

    const amountPiasters = toPiasters(input.amount);
    if (amountPiasters <= 0) {
      throw new DomainError('VALIDATION_ERROR');
    }

    const payerMembershipId = await this.resolveEditPayerMembershipId(
      existing.qattahId,
      existing.paidByMembershipId,
      input.paidByMembershipId,
    );

    const updated = await this.unitOfWork.runInTransaction(async (tx) => {
      await this.expenses.lockById(existing.id, tx);
      const locked = await this.expenses.findById(existing.id, tx);
      if (!locked) {
        throw new DomainError('EXPENSE_NOT_FOUND');
      }

      const currentCaller =
        await this.memberships.findActiveByQattahIdAndUserId(
          locked.qattahId,
          userId,
          tx,
        );
      if (!currentCaller) {
        throw new DomainError('EXPENSE_NOT_FOUND');
      }

      if (locked.createdBy !== userId) {
        throw new DomainError('EXPENSE_NOT_EDITABLE');
      }

      if (
        locked.status !== 'pending_approval' &&
        locked.status !== 'rejected'
      ) {
        throw new DomainError('EXPENSE_NOT_EDITABLE');
      }

      const participants = await this.memberships.findOpenByQattahIdOrdered(
        locked.qattahId,
        tx,
      );
      const participantIds = participants.map((membership) => membership.id);
      const shares =
        splitType === 'equal'
          ? calculateEqualSplit(amountPiasters, participantIds)
          : validateManualSplit(
              amountPiasters,
              input.shares ?? [],
              participantIds,
            );

      await this.expenseShares.deleteByExpenseId(locked.id, tx);

      const nextVersion = locked.version + 1;
      await this.expenses.update(
        locked.id,
        {
          description,
          amountPiasters,
          expenseDate: new Date(`${input.expenseDate}T00:00:00.000Z`),
          splitType,
          paidByMembershipId: payerMembershipId,
          version: nextVersion,
          status: 'pending_approval',
        },
        tx,
      );

      for (const share of shares) {
        await this.expenseShares.create(
          {
            expenseId: locked.id,
            membershipId: share.membershipId,
            amountPiasters: share.amountPiasters,
          },
          tx,
        );
      }

      await this.expenseVotes.create(
        {
          expenseId: locked.id,
          membershipId: currentCaller.id,
          expenseVersion: nextVersion,
          decision: 'approved',
        },
        tx,
      );

      const activeMembers = participants.filter(
        (membership) => membership.status === 'active',
      );
      const currentVotes = await this.expenseVotes.findByExpenseIdAndVersion(
        locked.id,
        nextVersion,
        tx,
      );
      const approvedIds = new Set(
        currentVotes
          .filter((vote) => vote.decision === 'approved')
          .map((vote) => vote.membershipId),
      );
      const hasRejectedVote = currentVotes.some(
        (vote) => vote.decision === 'rejected',
      );

      if (
        !hasRejectedVote &&
        activeMembers.every((membership) => approvedIds.has(membership.id))
      ) {
        return this.expenses.update(locked.id, { status: 'approved' }, tx);
      }

      const edited = await this.expenses.findById(locked.id, tx);
      if (!edited) {
        throw new DomainError('EXPENSE_NOT_FOUND');
      }

      return edited;
    });

    const qattah = await this.qattahs.findById(updated.qattahId);
    if (!qattah) {
      throw new DomainError('EXPENSE_NOT_FOUND');
    }

    logAppEvent(this.logger, 'expense.edited', {
      expenseId: updated.id,
      qattahId: updated.qattahId,
      email: user.email,
    });

    return this.toDetail(updated, qattah);
  }

  async getById(
    userId: string,
    expenseId: string,
  ): Promise<ExpenseDetailResult> {
    await this.requireActiveUser(userId);

    const expense = await this.expenses.findById(expenseId);
    if (!expense) {
      throw new DomainError('EXPENSE_NOT_FOUND');
    }

    const membership = await this.memberships.findActiveByQattahIdAndUserId(
      expense.qattahId,
      userId,
    );
    if (!membership) {
      throw new DomainError('EXPENSE_NOT_FOUND');
    }

    const qattah = await this.qattahs.findById(expense.qattahId);
    if (!qattah) {
      throw new DomainError('EXPENSE_NOT_FOUND');
    }

    return this.toDetail(expense, qattah);
  }

  private async resolveEditPayerMembershipId(
    qattahId: string,
    currentPayerMembershipId: string,
    paidByMembershipId?: string,
  ): Promise<string> {
    const payerId = paidByMembershipId ?? currentPayerMembershipId;
    const payer = await this.memberships.findById(payerId);
    if (
      !payer ||
      payer.qattahId !== qattahId ||
      !OPEN_PAYER_STATUSES.has(payer.status)
    ) {
      throw new DomainError('INVALID_PAYER');
    }

    return payer.id;
  }

  private async resolvePayerMembershipId(
    qattahId: string,
    callerMembershipId: string,
    paidByMembershipId?: string,
  ): Promise<string> {
    if (paidByMembershipId === undefined) {
      return callerMembershipId;
    }

    const payer = await this.memberships.findById(paidByMembershipId);
    if (
      !payer ||
      payer.qattahId !== qattahId ||
      !OPEN_PAYER_STATUSES.has(payer.status)
    ) {
      throw new DomainError('INVALID_PAYER');
    }

    return payer.id;
  }

  private async toDetail(
    expense: ExpenseRecord,
    qattah: QattahRecord,
  ): Promise<ExpenseDetailResult> {
    const memberships = await this.memberships.findByQattahId(expense.qattahId);
    const membershipById = new Map(
      memberships.map((membership) => [membership.id, membership]),
    );
    const shares = await this.expenseShares.findByExpenseId(expense.id);
    const votes = await this.expenseVotes.findByExpenseIdAndVersion(
      expense.id,
      expense.version,
    );

    return {
      id: expense.id,
      qattahId: expense.qattahId,
      description: expense.description,
      amount: fromPiasters(expense.amountPiasters),
      currency: qattah.currency,
      expenseDate: formatExpenseDate(expense.expenseDate),
      splitType: expense.splitType,
      status: expense.status,
      version: expense.version,
      paidByMembershipId: expense.paidByMembershipId,
      createdBy: expense.createdBy,
      shares: this.orderShares(shares, membershipById).map((share) => ({
        membershipId: share.membershipId,
        amount: fromPiasters(share.amountPiasters),
      })),
      votes: votes.map((vote) =>
        this.toVoteResult(vote, membershipById, expense.createdBy),
      ),
    };
  }

  private toListItem(
    expense: ExpenseRecord,
    qattah: QattahRecord,
  ): ExpenseListItem {
    return {
      id: expense.id,
      description: expense.description,
      amount: fromPiasters(expense.amountPiasters),
      currency: qattah.currency,
      expenseDate: formatExpenseDate(expense.expenseDate),
      splitType: expense.splitType,
      status: expense.status,
      version: expense.version,
      paidByMembershipId: expense.paidByMembershipId,
      createdBy: expense.createdBy,
    };
  }

  private orderShares(
    shares: ExpenseShareRecord[],
    membershipById: Map<string, MembershipRecord>,
  ): ExpenseShareRecord[] {
    return [...shares].sort((left, right) => {
      const leftMembership = membershipById.get(left.membershipId);
      const rightMembership = membershipById.get(right.membershipId);
      const leftCreated = leftMembership?.createdAt.getTime() ?? 0;
      const rightCreated = rightMembership?.createdAt.getTime() ?? 0;
      if (leftCreated !== rightCreated) {
        return leftCreated - rightCreated;
      }

      return left.membershipId.localeCompare(right.membershipId);
    });
  }

  private toVoteResult(
    vote: ExpenseVoteRecord,
    membershipById: Map<string, MembershipRecord>,
    createdBy: string,
  ): ExpenseVoteResult {
    const membership = membershipById.get(vote.membershipId);
    return {
      membershipId: vote.membershipId,
      decision: vote.decision,
      automatic: membership?.userId === createdBy,
    };
  }

  private async requireActiveUser(userId: string) {
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'active') {
      throw new DomainError('UNAUTHORIZED');
    }

    return user;
  }

  private async requireActiveMember(userId: string, qattahId: string) {
    const qattah = await this.qattahs.findById(qattahId);
    const membership = await this.memberships.findActiveByQattahIdAndUserId(
      qattahId,
      userId,
    );
    if (!qattah || !membership) {
      throw new DomainError('QATTAH_NOT_FOUND');
    }

    return membership;
  }
}
