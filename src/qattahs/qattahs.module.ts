import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RepositoriesModule } from '../repositories/repositories.module.js';
import { QattahsController } from './qattahs.controller.js';
import { QattahsService } from './qattahs.service.js';

@Module({
  imports: [AuthModule, PrismaModule, RepositoriesModule],
  controllers: [QattahsController],
  providers: [QattahsService],
})
export class QattahsModule {}
