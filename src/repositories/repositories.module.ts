import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { EmailTokenRepository } from './email-token.repository.js';
import { ExpenseRepository } from './expense.repository.js';
import { ExpenseShareRepository } from './expense-share.repository.js';
import { ExpenseVoteRepository } from './expense-vote.repository.js';
import { InvitationRepository } from './invitation.repository.js';
import { MembershipRepository } from './membership.repository.js';
import { QattahRepository } from './qattah.repository.js';
import { UserRepository } from './user.repository.js';

@Module({
  imports: [PrismaModule],
  providers: [
    UserRepository,
    EmailTokenRepository,
    QattahRepository,
    MembershipRepository,
    InvitationRepository,
    ExpenseRepository,
    ExpenseShareRepository,
    ExpenseVoteRepository,
  ],
  exports: [
    UserRepository,
    EmailTokenRepository,
    QattahRepository,
    MembershipRepository,
    InvitationRepository,
    ExpenseRepository,
    ExpenseShareRepository,
    ExpenseVoteRepository,
  ],
})
export class RepositoriesModule {}
