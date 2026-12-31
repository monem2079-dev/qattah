import type { MailMessage } from './mail-message.js';
import type { MailTransport } from './mail-transport.js';

export class MemoryMailTransport implements MailTransport {
  readonly sent: MailMessage[] = [];
  failNextSend = false;

  async send(message: MailMessage): Promise<void> {
    if (this.failNextSend) {
      this.failNextSend = false;
      throw new Error('SMTP send failed');
    }

    this.sent.push(message);
  }
}
