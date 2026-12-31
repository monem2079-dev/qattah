import { Injectable } from '@nestjs/common';
import type { Invitation, Prisma } from '../../generated/prisma/client.js';
import { prismaDb } from '../prisma/prisma-db.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class InvitationRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(
    data: Prisma.InvitationUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Invitation> {
    return prismaDb(this.prisma, tx).invitation.create({ data });
  }

  findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Invitation | null> {
    return prismaDb(this.prisma, tx).invitation.findUnique({ where: { id } });
  }

  findByMembershipId(
    membershipId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Invitation | null> {
    return prismaDb(this.prisma, tx).invitation.findUnique({
      where: { membershipId },
    });
  }

  findPendingByQattahIdAndEmail(
    qattahId: string,
    email: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Invitation | null> {
    return prismaDb(this.prisma, tx).invitation.findFirst({
      where: { qattahId, email, status: 'pending' },
    });
  }

  findByTokenHash(
    tokenHash: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Invitation | null> {
    return prismaDb(this.prisma, tx).invitation.findUnique({
      where: { tokenHash },
    });
  }

  findPendingByMembershipUserId(
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Invitation[]> {
    return prismaDb(this.prisma, tx).invitation.findMany({
      where: {
        status: 'pending',
        membership: { userId },
      },
    });
  }

  findPendingPastExpiresAt(
    now: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<Invitation[]> {
    return prismaDb(this.prisma, tx).invitation.findMany({
      where: {
        status: 'pending',
        expiresAt: { lte: now },
      },
    });
  }

  update(
    id: string,
    data: Prisma.InvitationUncheckedUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Invitation> {
    return prismaDb(this.prisma, tx).invitation.update({
      where: { id },
      data,
    });
  }

  delete(id: string, tx?: Prisma.TransactionClient): Promise<Invitation> {
    return prismaDb(this.prisma, tx).invitation.delete({ where: { id } });
  }
}
