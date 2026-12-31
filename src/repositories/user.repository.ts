import { Injectable } from '@nestjs/common';
import type { Prisma, User } from '../../generated/prisma/client.js';
import { prismaDb } from '../prisma/prisma-db.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(
    data: Prisma.UserUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<User> {
    return prismaDb(this.prisma, tx).user.create({ data });
  }

  findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<User | null> {
    return prismaDb(this.prisma, tx).user.findUnique({ where: { id } });
  }

  findByEmail(
    email: string,
    tx?: Prisma.TransactionClient,
  ): Promise<User | null> {
    return prismaDb(this.prisma, tx).user.findUnique({ where: { email } });
  }

  update(
    id: string,
    data: Prisma.UserUncheckedUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<User> {
    return prismaDb(this.prisma, tx).user.update({ where: { id }, data });
  }

  delete(id: string, tx?: Prisma.TransactionClient): Promise<User> {
    return prismaDb(this.prisma, tx).user.delete({ where: { id } });
  }
}
