import { Injectable } from '@nestjs/common';
import type { ExpenseShare, Prisma } from '../../generated/prisma/client.js';
import { prismaDb } from '../prisma/prisma-db.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class ExpenseShareRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(
    data: Prisma.ExpenseShareUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseShare> {
    return prismaDb(this.prisma, tx).expenseShare.create({ data });
  }

  findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseShare | null> {
    return prismaDb(this.prisma, tx).expenseShare.findUnique({
      where: { id },
    });
  }

  findByMembershipId(
    membershipId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseShare[]> {
    return prismaDb(this.prisma, tx).expenseShare.findMany({
      where: { membershipId },
    });
  }

  findByExpenseId(
    expenseId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseShare[]> {
    return prismaDb(this.prisma, tx).expenseShare.findMany({
      where: { expenseId },
    });
  }

  findByExpenseIds(
    expenseIds: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseShare[]> {
    if (expenseIds.length === 0) {
      return Promise.resolve([]);
    }

    return prismaDb(this.prisma, tx).expenseShare.findMany({
      where: { expenseId: { in: expenseIds } },
    });
  }

  update(
    id: string,
    data: Prisma.ExpenseShareUncheckedUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseShare> {
    return prismaDb(this.prisma, tx).expenseShare.update({
      where: { id },
      data,
    });
  }

  delete(id: string, tx?: Prisma.TransactionClient): Promise<ExpenseShare> {
    return prismaDb(this.prisma, tx).expenseShare.delete({ where: { id } });
  }

  async deleteByExpenseId(
    expenseId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await prismaDb(this.prisma, tx).expenseShare.deleteMany({
      where: { expenseId },
    });
  }
}
