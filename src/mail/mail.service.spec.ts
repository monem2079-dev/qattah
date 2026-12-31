import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { MAIL_TRANSPORT } from './mail-transport.js';
import { MailService } from './mail.service.js';
import { MemoryMailTransport } from './memory-mail.transport.js';

describe('MailService', () => {
  let moduleFixture: TestingModule;
  let mailService: MailService;
  let memoryTransport: MemoryMailTransport;

  beforeEach(async () => {
    memoryTransport = new MemoryMailTransport();
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MAIL_TRANSPORT)
      .useValue(memoryTransport)
      .compile();
    await moduleFixture.init();
    mailService = moduleFixture.get(MailService);
  });

  afterEach(async () => {
    await moduleFixture.close();
  });

  it('sends a registration confirmation email through the in-memory transport', async () => {
    await mailService.sendRegistrationConfirmation(
      'ahmed@example.com',
      'verify-token',
    );

    expect(memoryTransport.sent).toHaveLength(1);
    expect(memoryTransport.sent[0]?.to).toBe('ahmed@example.com');
    expect(memoryTransport.sent[0]?.text).toContain('verify-token');
    expect(memoryTransport.sent[0]?.text).toContain(
      'POST /api/auth/verify-email',
    );
    expect(memoryTransport.sent[0]?.text).toContain('24 hours');
  });

  it('sends a registration invitation email through the in-memory transport', async () => {
    await mailService.sendRegistrationInvitation(
      'mona@example.com',
      'Maadi apartment',
      'ahmed@example.com',
      'invite-token',
    );

    expect(memoryTransport.sent[0]?.text).toContain('Maadi apartment');
    expect(memoryTransport.sent[0]?.text).toContain('ahmed@example.com');
    expect(memoryTransport.sent[0]?.text).toContain('invite-token');
    expect(memoryTransport.sent[0]?.text).toContain(
      'Register with this email to join the Qattah.',
    );
    expect(memoryTransport.sent[0]?.text).toContain(
      'GET /api/invitations/token/:token',
    );
  });

  it('sends a join invitation email through the in-memory transport', async () => {
    await mailService.sendJoinInvitation(
      'sara@example.com',
      'Maadi apartment',
      'ahmed@example.com',
      'invitation-id',
    );

    expect(memoryTransport.sent[0]?.text).toContain('Maadi apartment');
    expect(memoryTransport.sent[0]?.text).toContain('invitation-id');
    expect(memoryTransport.sent[0]?.text).toContain(
      'You can accept or reject this invitation.',
    );
    expect(memoryTransport.sent[0]?.text).toContain(
      'POST /api/invitations/:invitationId/accept',
    );
    expect(memoryTransport.sent[0]?.text).toContain(
      'POST /api/invitations/:invitationId/reject',
    );
  });

  it('sends a password reset email through the in-memory transport', async () => {
    await mailService.sendPasswordReset('ahmed@example.com', 'reset-token');

    expect(memoryTransport.sent[0]?.text).toContain('reset-token');
    expect(memoryTransport.sent[0]?.text).toContain(
      'POST /api/auth/reset-password',
    );
    expect(memoryTransport.sent[0]?.text).toContain('1 hour');
  });

  it('logs a failed send without writing the raw token', async () => {
    const errorSpy = vi.spyOn(Logger.prototype, 'error');
    memoryTransport.failNextSend = true;

    await expect(
      mailService.sendRegistrationConfirmation(
        'ahmed@example.com',
        'secret-token',
      ),
    ).rejects.toThrow('Failed to send email');

    expect(errorSpy).toHaveBeenCalled();
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('secret-token');
    errorSpy.mockRestore();
  });
});
