import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request.js';
import { JwtGuard } from '../auth/jwt.guard.js';
import { CreateQattahDto } from './create-qattah.dto.js';
import { QattahIdParamDto } from './qattah-id-param.dto.js';
import {
  QattahsService,
  type CreateQattahResult,
  type QattahDetailResult,
  type QattahListResult,
} from './qattahs.service.js';

@Controller('qattahs')
@UseGuards(JwtGuard)
export class QattahsController {
  constructor(private readonly qattahs: QattahsService) {}

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Body() body: CreateQattahDto,
  ): Promise<CreateQattahResult> {
    return this.qattahs.create(
      request.user.userId,
      body.name,
      body.description,
    );
  }

  @Get()
  list(@Req() request: AuthenticatedRequest): Promise<QattahListResult> {
    return this.qattahs.list(request.user.userId);
  }

  @Get(':qattahId')
  getById(
    @Req() request: AuthenticatedRequest,
    @Param() params: QattahIdParamDto,
  ): Promise<QattahDetailResult> {
    return this.qattahs.getById(request.user.userId, params.qattahId);
  }
}
