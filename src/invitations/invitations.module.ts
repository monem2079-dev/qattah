import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MailModule } from '../mail/mail.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RepositoriesModule } from '../repositories/repositories.module.js';
import { InvitationExpiryJob } from './invitation-expiry.job.js';
import { InvitationController } from './invitations.controller.js';
import { InvitationsService } from './invitations.service.js';

@Module({
  imports: [AuthModule, MailModule, PrismaModule, RepositoriesModule],
  controllers: [InvitationController],
  providers: [InvitationsService, InvitationExpiryJob],
})
export class InvitationsModule {}
