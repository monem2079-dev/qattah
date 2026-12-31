import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InvitationsService } from './invitations.service.js';

@Injectable()
export class InvitationExpiryJob {
  constructor(private readonly invitations: InvitationsService) {}

  @Cron('0 0 * * *', { timeZone: 'UTC' })
  expireLeftoverPendingInvitations(): Promise<void> {
    return this.invitations.expirePendingPastDue();
  }
}
