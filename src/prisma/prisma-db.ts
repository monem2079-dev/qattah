import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from './prisma.service.js';

export type PrismaDb = PrismaService | Prisma.TransactionClient;

export function prismaDb(
  prisma: PrismaService,
  tx?: Prisma.TransactionClient,
): PrismaDb {
  return tx ?? prisma;
}
