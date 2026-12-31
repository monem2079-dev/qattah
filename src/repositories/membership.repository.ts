import { Injectable } from '@nestjs/common';
import type { Membership, Prisma } from '../../generated/prisma/client.js';
import { prismaDb } from '../prisma/prisma-db.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class MembershipRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(
    data: Prisma.MembershipUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Membership> {
    return prismaDb(this.prisma, tx).membership.create({ data });
  }

  findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Membership | null> {
    return prismaDb(this.prisma, tx).membership.findUnique({ where: { id } });
  }

  findPendingByEmail(
    email: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Membership[]> {
    return prismaDb(this.prisma, tx).membership.findMany({
      where: { email, status: 'pending' },
    });
  }

  findActiveByUserId(
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Membership[]> {
    return prismaDb(this.prisma, tx).membership.findMany({
      where: { userId, status: 'active' },
    });
  }

  findActiveByQattahIdAndUserId(
    qattahId: string,
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Membership | null> {
    return prismaDb(this.prisma, tx).membership.findFirst({
      where: { qattahId, userId, status: 'active' },
    });
  }

  findByQattahId(
    qattahId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Membership[]> {
    return prismaDb(this.prisma, tx).membership.findMany({
      where: { qattahId },
    });
  }

  findOpenByQattahIdOrdered(
    qattahId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Membership[]> {
    return prismaDb(this.prisma, tx).membership.findMany({
      where: {
        qattahId,
        status: { in: ['active', 'pending'] },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  findOpenByQattahIdAndEmail(
    qattahId: string,
    email: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Membership | null> {
    return prismaDb(this.prisma, tx).membership.findFirst({
      where: {
        qattahId,
        email,
        status: { in: ['pending', 'active'] },
      },
    });
  }

  update(
    id: string,
    data: Prisma.MembershipUncheckedUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Membership> {
    return prismaDb(this.prisma, tx).membership.update({
      where: { id },
      data,
    });
  }

  delete(id: string, tx?: Prisma.TransactionClient): Promise<Membership> {
    return prismaDb(this.prisma, tx).membership.delete({ where: { id } });
  }
}
