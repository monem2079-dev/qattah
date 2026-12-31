import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from './auth/auth.module.js';
import { ExpensesModule } from './expenses/expenses.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { MailModule } from './mail/mail.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { QattahsModule } from './qattahs/qattahs.module.js';
import { RepositoriesModule } from './repositories/repositories.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    RepositoriesModule,
    MailModule,
    AuthModule,
    QattahsModule,
    InvitationsModule,
    ExpensesModule,
  ],
})
export class AppModule {}
