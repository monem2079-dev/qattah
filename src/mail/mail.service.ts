import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { requireMailConfig } from '../require-mail-config.js';
import { MAIL_TRANSPORT, type MailTransport } from './mail-transport.js';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly from: string;

  constructor(
    configService: ConfigService,
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
  ) {
    this.from = requireMailConfig(configService).from;
  }

  sendRegistrationConfirmation(to: string, token: string): Promise<void> {
    return this.send(to, 'Confirm your email', [
      'Confirm your Qattah account.',
      'This verification token is valid for 24 hours.',
      `Token: ${token}`,
      'API path: POST /api/auth/verify-email',
    ]);
  }

  sendRegistrationInvitation(
    to: string,
    qattahName: string,
    inviterIdentity: string,
    token: string,
  ): Promise<void> {
    return this.send(to, `Invitation to join ${qattahName}`, [
      `${inviterIdentity} invited you to join ${qattahName}.`,
      'Register with this email to join the Qattah.',
      `Invitation token: ${token}`,
      'API path: GET /api/invitations/token/:token',
    ]);
  }

  sendJoinInvitation(
    to: string,
    qattahName: string,
    inviterIdentity: string,
    invitationId: string,
  ): Promise<void> {
    return this.send(to, `Invitation to join ${qattahName}`, [
      `${inviterIdentity} invited you to join ${qattahName}.`,
      'You can accept or reject this invitation.',
      `Invitation id: ${invitationId}`,
      'API path: POST /api/invitations/:invitationId/accept',
      'API path: POST /api/invitations/:invitationId/reject',
    ]);
  }

  sendPasswordReset(to: string, token: string): Promise<void> {
    return this.send(to, 'Reset your password', [
      'Reset your Qattah password.',
      'This reset token is valid for 1 hour.',
      `Token: ${token}`,
      'API path: POST /api/auth/reset-password',
    ]);
  }

  private async send(
    to: string,
    subject: string,
    lines: string[],
  ): Promise<void> {
    try {
      await this.transport.send({
        to,
        from: this.from,
        subject,
        text: lines.join('\n'),
      });
    } catch {
      this.logger.error(`Failed to send email to ${to}`);
      throw new Error('Failed to send email');
    }
  }
}
