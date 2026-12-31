import { Injectable } from '@nestjs/common';
import type { Expense, Prisma } from '../../generated/prisma/client.js';
import { prismaDb } from '../prisma/prisma-db.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class ExpenseRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(
    data: Prisma.ExpenseUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Expense> {
    return prismaDb(this.prisma, tx).expense.create({ data });
  }

  findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Expense | null> {
    return prismaDb(this.prisma, tx).expense.findUnique({ where: { id } });
  }

  async lockById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await prismaDb(this.prisma, tx).$queryRaw`
      SELECT "id" FROM "expenses" WHERE "id" = CAST(${id} AS uuid) FOR UPDATE
    `;
  }

  findByQattahIdOrdered(
    qattahId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Expense[]> {
    return prismaDb(this.prisma, tx).expense.findMany({
      where: { qattahId },
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  findApprovedByQattahId(
    qattahId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Expense[]> {
    return prismaDb(this.prisma, tx).expense.findMany({
      where: { qattahId, status: 'approved' },
    });
  }

  countPendingApprovalByQattahId(
    qattahId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    return prismaDb(this.prisma, tx).expense.count({
      where: { qattahId, status: 'pending_approval' },
    });
  }

  update(
    id: string,
    data: Prisma.ExpenseUncheckedUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Expense> {
    return prismaDb(this.prisma, tx).expense.update({ where: { id }, data });
  }

  delete(id: string, tx?: Prisma.TransactionClient): Promise<Expense> {
    return prismaDb(this.prisma, tx).expense.delete({ where: { id } });
  }
}
