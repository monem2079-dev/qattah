import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/configure-app.js';
import { MAIL_TRANSPORT } from '../src/mail/mail-transport.js';
import { MemoryMailTransport } from '../src/mail/memory-mail.transport.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { requireDatabaseUrl } from '../src/require-database-url.js';
import { requireJwtSecret } from '../src/require-jwt-secret.js';
import { requireMailConfig } from '../src/require-mail-config.js';
import { raiseAuthRateLimitForTests } from './raise-auth-rate-limit.js';

type MemberRow = {
  membershipId: string;
  userId: string | null;
  email: string;
  role: string;
  status: string;
  balance: string;
};

type ShareRow = {
  membershipId: string;
  amount: string;
};

describe('Critical API flows and first-release acceptance (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let memoryTransport: MemoryMailTransport;
  const createdEmails: string[] = [];
  const createdQattahIds: string[] = [];

  beforeEach(async () => {
    memoryTransport = new MemoryMailTransport();
    const moduleFixture: TestingModule = await raiseAuthRateLimitForTests(
      Test.createTestingModule({
        imports: [AppModule],
      }).overrideProvider(MAIL_TRANSPORT).useValue(memoryTransport),
    ).compile();

    app = moduleFixture.createNestApplication();
    const configService = app.get(ConfigService);
    requireDatabaseUrl(configService);
    requireJwtSecret(configService);
    requireMailConfig(configService);
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterEach(async () => {
    if (createdQattahIds.length > 0) {
      const expenses = await prisma.expense.findMany({
        where: { qattahId: { in: createdQattahIds } },
        select: { id: true },
      });
      const expenseIds = expenses.map((row) => row.id);
      if (expenseIds.length > 0) {
        await prisma.expenseShare.deleteMany({
          where: { expenseId: { in: expenseIds } },
        });
        await prisma.expenseVote.deleteMany({
          where: { expenseId: { in: expenseIds } },
        });
        await prisma.expense.deleteMany({
          where: { id: { in: expenseIds } },
        });
      }
      await prisma.qattah.deleteMany({
        where: { id: { in: createdQattahIds } },
      });
      createdQattahIds.length = 0;
    }
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
      createdEmails.length = 0;
    }
    await app.close();
  });

  function uniqueEmail(prefix: string): string {
    return `${prefix}-${randomUUID()}@example.com`.toLowerCase();
  }

  function emailTextTo(to: string): string {
    const message = [...memoryTransport.sent]
      .reverse()
      .find((row) => row.to === to);
    expect(message).toBeDefined();
    return message?.text ?? '';
  }

  function confirmationToken(email: string): string {
    const match = emailTextTo(email).match(/^Token: (.+)$/m);
    expect(match?.[1]).toBeDefined();
    return match?.[1] ?? '';
  }

  function invitationToken(email: string): string {
    const match = emailTextTo(email).match(/^Invitation token: (.+)$/m);
    expect(match?.[1]).toBeDefined();
    return match?.[1] ?? '';
  }

  async function register(email: string): Promise<void> {
    createdEmails.push(email);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email,
        password: 'secret123',
        passwordConfirmation: 'secret123',
      })
      .expect(201);
  }

  async function confirm(email: string): Promise<void> {
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: confirmationToken(email) })
      .expect(200);
  }

  async function login(
    email: string,
  ): Promise<{ token: string; userId: string }> {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'secret123',
      })
      .expect(200);

    return {
      token: response.body.token as string,
      userId: response.body.user.id as string,
    };
  }

  async function createVerifiedUser(prefix: string): Promise<{
    email: string;
    token: string;
    userId: string;
  }> {
    const email = uniqueEmail(prefix);
    await register(email);
    await confirm(email);
    const session = await login(email);
    return { email, ...session };
  }

  async function createQattah(
    token: string,
    name = 'Maadi apartment',
  ): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${token}`)
      .send({ name })
      .expect(201);
    createdQattahIds.push(response.body.id as string);
    return response.body.id as string;
  }

  async function invite(
    token: string,
    qattahId: string,
    email: string,
  ): Promise<string> {
    const response = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/invitations`)
      .set('Authorization', `Bearer ${token}`)
      .send({ email })
      .expect(201);
    return response.body.invitationId as string;
  }

  async function acceptInvitation(
    token: string,
    invitationId: string,
  ): Promise<void> {
    await request(app.getHttpServer())
      .post(`/api/invitations/${invitationId}/accept`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  }

  async function readQattah(
    token: string,
    qattahId: string,
  ): Promise<{ members: MemberRow[] }> {
    const response = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return { members: response.body.members as MemberRow[] };
  }

  function memberByEmail(members: MemberRow[], email: string): MemberRow {
    const member = members.find((row) => row.email === email);
    expect(member).toBeDefined();
    return member as MemberRow;
  }

  async function markPastDue(invitationId: string): Promise<void> {
    await prisma.invitation.update({
      where: { id: invitationId },
      data: { expiresAt: new Date('2020-01-01T00:00:00.000Z') },
    });
  }

  it('registers, confirms, logs in with a JWT, and logs out', async () => {
    const email = uniqueEmail('flow-auth');
    await register(email);
    await confirm(email);

    const loginResponse = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'secret123',
      })
      .expect(200);

    expect(loginResponse.body.tokenType).toBe('Bearer');
    expect(loginResponse.body.expiresIn).toBe(604800);
    expect(typeof loginResponse.body.token).toBe('string');
    expect(loginResponse.body.token.length).toBeGreaterThan(0);
    expect(loginResponse.body.user).toEqual({
      id: expect.any(String),
      email,
      status: 'active',
    });

    const logout = await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${loginResponse.body.token as string}`)
      .expect(200);
    expect(logout.body).toEqual({ message: 'Logged out' });
  });

  it('creates a Qattah and lets an existing user accept an invitation', async () => {
    const owner = await createVerifiedUser('flow-accept-owner');
    const invitee = await createVerifiedUser('flow-accept-invitee');
    const qattahId = await createQattah(owner.token);
    const invitationId = await invite(owner.token, qattahId, invitee.email);

    await acceptInvitation(invitee.token, invitationId);

    const detail = await readQattah(invitee.token, qattahId);
    expect(memberByEmail(detail.members, invitee.email)).toMatchObject({
      userId: invitee.userId,
      status: 'active',
      role: 'member',
    });
  });

  it('lets an existing user reject an invitation and leaves the Qattah without that member', async () => {
    const owner = await createVerifiedUser('flow-reject-owner');
    const invitee = await createVerifiedUser('flow-reject-invitee');
    const qattahId = await createQattah(owner.token);
    const invitationId = await invite(owner.token, qattahId, invitee.email);

    await request(app.getHttpServer())
      .post(`/api/invitations/${invitationId}/reject`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(200);

    const detail = await readQattah(owner.token, qattahId);
    expect(detail.members.map((row) => row.email)).toEqual([owner.email]);
    expect(
      detail.members.some(
        (row) =>
          row.email === invitee.email &&
          (row.status === 'active' || row.status === 'pending'),
      ),
    ).toBe(false);

    const hidden = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(404);
    expect(hidden.body.error.code).toBe('QATTAH_NOT_FOUND');
  });

  it('assigns a share to a new email, then shows that share after registration', async () => {
    const owner = await createVerifiedUser('flow-share-owner');
    const qattahId = await createQattah(owner.token);
    const inviteeEmail = uniqueEmail('flow-share-invitee');
    await invite(owner.token, qattahId, inviteeEmail);

    const beforeJoin = await readQattah(owner.token, qattahId);
    const ownerMember = memberByEmail(beforeJoin.members, owner.email);
    const pendingMember = memberByEmail(beforeJoin.members, inviteeEmail);
    expect(pendingMember.status).toBe('pending');

    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Taxi',
        amount: '80.00',
        expenseDate: '2026-12-31',
        splitType: 'manual',
        shares: [
          { membershipId: ownerMember.membershipId, amount: '30.00' },
          { membershipId: pendingMember.membershipId, amount: '50.00' },
        ],
      })
      .expect(201);
    expect(created.body.status).toBe('approved');

    await register(inviteeEmail);
    await confirm(inviteeEmail);
    const invitee = await login(inviteeEmail);

    const expense = await request(app.getHttpServer())
      .get(`/api/expenses/${created.body.id as string}`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(200);
    expect(expense.body.shares).toEqual(
      expect.arrayContaining([
        {
          membershipId: pendingMember.membershipId,
          amount: '50.00',
        },
      ]),
    );

    const afterJoin = await readQattah(invitee.token, qattahId);
    expect(memberByEmail(afterJoin.members, inviteeEmail)).toMatchObject({
      membershipId: pendingMember.membershipId,
      userId: invitee.userId,
      status: 'active',
    });
  });

  it('equal-splits an amount that does not divide evenly', async () => {
    const owner = await createVerifiedUser('flow-equal-owner');
    const member = await createVerifiedUser('flow-equal-member');
    const qattahId = await createQattah(owner.token);
    const invitationId = await invite(owner.token, qattahId, member.email);
    await acceptInvitation(member.token, invitationId);
    const pendingEmail = uniqueEmail('flow-equal-pending');
    await invite(owner.token, qattahId, pendingEmail);

    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Groceries',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(201);

    const amounts = (created.body.shares as ShareRow[]).map((row) => row.amount);
    expect(amounts).toHaveLength(3);
    expect(amounts.sort()).toEqual(['33.33', '33.33', '33.34']);
    expect(
      amounts.reduce((sum, amount) => sum + Number(amount), 0).toFixed(2),
    ).toBe('100.00');
  });

  it('rejects a manual split whose shares do not sum to the amount', async () => {
    const owner = await createVerifiedUser('flow-mismatch-owner');
    const qattahId = await createQattah(owner.token);
    const detail = await readQattah(owner.token, qattahId);
    const ownerMember = memberByEmail(detail.members, owner.email);

    const mismatch = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'manual',
        shares: [{ membershipId: ownerMember.membershipId, amount: '40.00' }],
      })
      .expect(400);
    expect(mismatch.body).toEqual({
      error: {
        code: 'SPLIT_SUM_MISMATCH',
        message: 'Manual shares do not sum to the expense amount',
      },
    });
  });

  it('approves an expense after every full member accepts and updates balances', async () => {
    const owner = await createVerifiedUser('flow-approve-owner');
    const member = await createVerifiedUser('flow-approve-member');
    const qattahId = await createQattah(owner.token);
    const invitationId = await invite(owner.token, qattahId, member.email);
    await acceptInvitation(member.token, invitationId);

    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(201);
    expect(created.body.status).toBe('pending_approval');

    const pendingList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(pendingList.body.items[0].myBalance).toBe('0.00');

    const approved = await request(app.getHttpServer())
      .post(`/api/expenses/${created.body.id as string}/approve`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    expect(approved.body.status).toBe('approved');

    const ownerList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(ownerList.body.items[0].myBalance).toBe('50.00');

    const memberList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    expect(memberList.body.items[0].myBalance).toBe('-50.00');
  });

  it('keeps balances unchanged after one member rejects an expense', async () => {
    const owner = await createVerifiedUser('flow-expense-reject-owner');
    const member = await createVerifiedUser('flow-expense-reject-member');
    const qattahId = await createQattah(owner.token);
    const invitationId = await invite(owner.token, qattahId, member.email);
    await acceptInvitation(member.token, invitationId);

    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(201);

    const rejected = await request(app.getHttpServer())
      .post(`/api/expenses/${created.body.id as string}/reject`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    expect(rejected.body.status).toBe('rejected');

    const detail = await readQattah(owner.token, qattahId);
    expect(detail.members.every((row) => row.balance === '0.00')).toBe(true);

    const ownerList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(ownerList.body.items[0].myBalance).toBe('0.00');
  });

  it('waits for a new member who joins while an expense is still pending', async () => {
    const owner = await createVerifiedUser('flow-join-owner');
    const member = await createVerifiedUser('flow-join-member');
    const joined = await createVerifiedUser('flow-join-later');
    const qattahId = await createQattah(owner.token);
    const memberInvitationId = await invite(
      owner.token,
      qattahId,
      member.email,
    );
    await acceptInvitation(member.token, memberInvitationId);

    const created = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(201);
    expect(created.body.status).toBe('pending_approval');

    const laterInvitationId = await invite(owner.token, qattahId, joined.email);
    await acceptInvitation(joined.token, laterInvitationId);

    const afterMemberVote = await request(app.getHttpServer())
      .post(`/api/expenses/${created.body.id as string}/approve`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    expect(afterMemberVote.body.status).toBe('pending_approval');

    const stillPending = await request(app.getHttpServer())
      .get(`/api/expenses/${created.body.id as string}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(stillPending.body.status).toBe('pending_approval');

    const completed = await request(app.getHttpServer())
      .post(`/api/expenses/${created.body.id as string}/approve`)
      .set('Authorization', `Bearer ${joined.token}`)
      .expect(200);
    expect(completed.body.status).toBe('approved');
  });

  it('returns QATTAH_NOT_FOUND when a non-member reads a Qattah', async () => {
    const owner = await createVerifiedUser('flow-hidden-owner');
    const stranger = await createVerifiedUser('flow-hidden-stranger');
    const qattahId = await createQattah(owner.token);

    const hidden = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .expect(404);
    expect(hidden.body).toEqual({
      error: {
        code: 'QATTAH_NOT_FOUND',
        message: 'Qattah does not exist or caller is not a full member',
      },
    });
  });

  it('rejects login before email confirmation', async () => {
    const email = uniqueEmail('flow-unverified');
    await register(email);

    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'secret123',
      })
      .expect(403);
    expect(response.body).toEqual({
      error: {
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Login attempted before confirmation',
      },
    });
  });

  it('does not let an expired invitation token join a user', async () => {
    const owner = await createVerifiedUser('flow-expired-owner');
    const qattahId = await createQattah(owner.token);
    const inviteeEmail = uniqueEmail('flow-expired-invitee');
    const invitationId = await invite(owner.token, qattahId, inviteeEmail);
    const rawToken = invitationToken(inviteeEmail);
    await markPastDue(invitationId);

    const inspected = await request(app.getHttpServer())
      .get(`/api/invitations/token/${rawToken}`)
      .expect(200);
    expect(inspected.body.status).toBe('expired');

    await register(inviteeEmail);
    await confirm(inviteeEmail);
    const invitee = await login(inviteeEmail);

    const list = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(200);
    expect(list.body).toEqual({ items: [] });

    const hidden = await request(app.getHttpServer())
      .get(`/api/qattahs/${qattahId}`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .expect(404);
    expect(hidden.body.error.code).toBe('QATTAH_NOT_FOUND');
  });

  it('completes the API flows end-to-end example', async () => {
    const ahmedEmail = uniqueEmail('ahmed');
    await register(ahmedEmail);
    await confirm(ahmedEmail);
    const ahmed = await login(ahmedEmail);

    const qattahId = await createQattah(ahmed.token, 'Maadi apartment');

    const sara = await createVerifiedUser('sara');
    const saraInvitationId = await invite(ahmed.token, qattahId, sara.email);
    await acceptInvitation(sara.token, saraInvitationId);

    const monaEmail = uniqueEmail('mona');
    await invite(ahmed.token, qattahId, monaEmail);

    const beforeExpense = await readQattah(ahmed.token, qattahId);
    const ahmedMember = memberByEmail(beforeExpense.members, ahmedEmail);
    const saraMember = memberByEmail(beforeExpense.members, sara.email);
    const monaPending = memberByEmail(beforeExpense.members, monaEmail);

    const equalExpense = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${ahmed.token}`)
      .send({
        description: 'Dinner',
        amount: '300.00',
        expenseDate: '2026-12-31',
        splitType: 'equal',
      })
      .expect(201);
    expect(equalExpense.body.shares).toEqual(
      expect.arrayContaining([
        { membershipId: ahmedMember.membershipId, amount: '100.00' },
        { membershipId: saraMember.membershipId, amount: '100.00' },
        { membershipId: monaPending.membershipId, amount: '100.00' },
      ]),
    );

    const approved = await request(app.getHttpServer())
      .post(`/api/expenses/${equalExpense.body.id as string}/approve`)
      .set('Authorization', `Bearer ${sara.token}`)
      .expect(200);
    expect(approved.body.status).toBe('approved');

    await register(monaEmail);
    await confirm(monaEmail);
    const mona = await login(monaEmail);

    const monaList = await request(app.getHttpServer())
      .get('/api/qattahs')
      .set('Authorization', `Bearer ${mona.token}`)
      .expect(200);
    expect(monaList.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: qattahId,
          name: 'Maadi apartment',
        }),
      ]),
    );

    const monaExpense = await request(app.getHttpServer())
      .get(`/api/expenses/${equalExpense.body.id as string}`)
      .set('Authorization', `Bearer ${mona.token}`)
      .expect(200);
    expect(monaExpense.body.shares).toEqual(
      expect.arrayContaining([
        { membershipId: monaPending.membershipId, amount: '100.00' },
      ]),
    );

    const afterJoin = await readQattah(ahmed.token, qattahId);
    const monaMember = memberByEmail(afterJoin.members, monaEmail);
    const balancesAfterApproval = new Map(
      afterJoin.members.map((row) => [row.email, row.balance]),
    );

    const manualExpense = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${mona.token}`)
      .send({
        description: 'Taxi',
        amount: '90.00',
        expenseDate: '2026-12-31',
        splitType: 'manual',
        shares: [
          { membershipId: monaMember.membershipId, amount: '40.00' },
          { membershipId: ahmedMember.membershipId, amount: '30.00' },
          { membershipId: saraMember.membershipId, amount: '20.00' },
        ],
      })
      .expect(201);
    expect(manualExpense.body.status).toBe('pending_approval');

    const rejected = await request(app.getHttpServer())
      .post(`/api/expenses/${manualExpense.body.id as string}/reject`)
      .set('Authorization', `Bearer ${ahmed.token}`)
      .expect(200);
    expect(rejected.body.status).toBe('rejected');

    const afterReject = await readQattah(ahmed.token, qattahId);
    expect(
      new Map(afterReject.members.map((row) => [row.email, row.balance])),
    ).toEqual(balancesAfterApproval);
  });

  it('returns VALIDATION_ERROR for a negative manual share', async () => {
    const owner = await createVerifiedUser('flow-negative-owner');
    const qattahId = await createQattah(owner.token);
    const detail = await readQattah(owner.token, qattahId);
    const ownerMember = memberByEmail(detail.members, owner.email);

    const response = await request(app.getHttpServer())
      .post(`/api/qattahs/${qattahId}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        description: 'Dinner',
        amount: '100.00',
        expenseDate: '2026-12-31',
        splitType: 'manual',
        shares: [
          { membershipId: ownerMember.membershipId, amount: '-1.00' },
        ],
      })
      .expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns VALIDATION_ERROR for a Qattah name longer than 80 characters after trim', async () => {
    const owner = await createVerifiedUser('flow-name-owner');

    const response = await request(app.getHttpServer())
      .post('/api/qattahs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: `  ${'A'.repeat(81)}  ` })
      .expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});
