import type { MailMessage } from './mail-message.js';

export const MAIL_TRANSPORT = 'MAIL_TRANSPORT';

export interface MailTransport {
  send(message: MailMessage): Promise<void>;
}
