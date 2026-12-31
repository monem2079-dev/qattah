import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import { requireMailConfig } from '../require-mail-config.js';
import type { MailMessage } from './mail-message.js';
import type { MailTransport } from './mail-transport.js';

@Injectable()
export class SmtpMailTransport implements MailTransport {
  private readonly transporter: Transporter;

  constructor(configService: ConfigService) {
    const mailConfig = requireMailConfig(configService);
    this.transporter = createTransport({
      host: mailConfig.host,
      port: mailConfig.port,
      auth: {
        user: mailConfig.user,
        pass: mailConfig.password,
      },
    });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transporter.sendMail({
      from: message.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
  }
}
