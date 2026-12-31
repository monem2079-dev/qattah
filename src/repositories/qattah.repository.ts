import { Injectable } from '@nestjs/common';
import type { Prisma, Qattah } from '../../generated/prisma/client.js';
import { prismaDb } from '../prisma/prisma-db.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class QattahRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(
    data: Prisma.QattahUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Qattah> {
    return prismaDb(this.prisma, tx).qattah.create({ data });
  }

  findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Qattah | null> {
    return prismaDb(this.prisma, tx).qattah.findUnique({ where: { id } });
  }

  findByIds(
    ids: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Qattah[]> {
    if (ids.length === 0) {
      return Promise.resolve([]);
    }

    return prismaDb(this.prisma, tx).qattah.findMany({
      where: { id: { in: ids } },
    });
  }

  update(
    id: string,
    data: Prisma.QattahUncheckedUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Qattah> {
    return prismaDb(this.prisma, tx).qattah.update({ where: { id }, data });
  }

  delete(id: string, tx?: Prisma.TransactionClient): Promise<Qattah> {
    return prismaDb(this.prisma, tx).qattah.delete({ where: { id } });
  }
}
