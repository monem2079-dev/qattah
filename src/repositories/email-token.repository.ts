import { Injectable } from '@nestjs/common';
import type { EmailToken, Prisma } from '../../generated/prisma/client.js';
import { prismaDb } from '../prisma/prisma-db.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class EmailTokenRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(
    data: Prisma.EmailTokenUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<EmailToken> {
    return prismaDb(this.prisma, tx).emailToken.create({ data });
  }

  findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<EmailToken | null> {
    return prismaDb(this.prisma, tx).emailToken.findUnique({ where: { id } });
  }

  findByTokenHash(
    tokenHash: string,
    tx?: Prisma.TransactionClient,
  ): Promise<EmailToken | null> {
    return prismaDb(this.prisma, tx).emailToken.findUnique({
      where: { tokenHash },
    });
  }

  findUnusedVerificationByUserId(
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<EmailToken[]> {
    return prismaDb(this.prisma, tx).emailToken.findMany({
      where: {
        userId,
        type: 'email_verification',
        usedAt: null,
      },
    });
  }

  findUnusedPasswordResetByUserId(
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<EmailToken[]> {
    return prismaDb(this.prisma, tx).emailToken.findMany({
      where: {
        userId,
        type: 'password_reset',
        usedAt: null,
      },
    });
  }

  update(
    id: string,
    data: Prisma.EmailTokenUncheckedUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<EmailToken> {
    return prismaDb(this.prisma, tx).emailToken.update({
      where: { id },
      data,
    });
  }

  delete(id: string, tx?: Prisma.TransactionClient): Promise<EmailToken> {
    return prismaDb(this.prisma, tx).emailToken.delete({ where: { id } });
  }
}
