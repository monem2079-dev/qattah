import { Module } from '@nestjs/common';
import { MailService } from './mail.service.js';
import { MAIL_TRANSPORT } from './mail-transport.js';
import { SmtpMailTransport } from './smtp-mail.transport.js';

@Module({
  providers: [
    SmtpMailTransport,
    {
      provide: MAIL_TRANSPORT,
      useExisting: SmtpMailTransport,
    },
    MailService,
  ],
  exports: [MailService],
})
export class MailModule {}
