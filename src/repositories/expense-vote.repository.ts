import { Injectable } from '@nestjs/common';
import type { ExpenseVote, Prisma } from '../../generated/prisma/client.js';
import { prismaDb } from '../prisma/prisma-db.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class ExpenseVoteRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(
    data: Prisma.ExpenseVoteUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseVote> {
    return prismaDb(this.prisma, tx).expenseVote.create({ data });
  }

  findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseVote | null> {
    return prismaDb(this.prisma, tx).expenseVote.findUnique({ where: { id } });
  }

  findByExpenseIdAndVersion(
    expenseId: string,
    expenseVersion: number,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseVote[]> {
    return prismaDb(this.prisma, tx).expenseVote.findMany({
      where: { expenseId, expenseVersion },
    });
  }

  update(
    id: string,
    data: Prisma.ExpenseVoteUncheckedUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseVote> {
    return prismaDb(this.prisma, tx).expenseVote.update({
      where: { id },
      data,
    });
  }

  delete(id: string, tx?: Prisma.TransactionClient): Promise<ExpenseVote> {
    return prismaDb(this.prisma, tx).expenseVote.delete({ where: { id } });
  }
}
