import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request.js';
import { JwtGuard } from '../auth/jwt.guard.js';
import { CreateInvitationDto } from './create-invitation.dto.js';
import {
  InvitationCreateParamsDto,
  InvitationIdParamDto,
  InvitationResendParamsDto,
} from './invitation-route-params.dto.js';
import {
  InvitationsService,
  type InvitationAcceptResult,
  type InvitationInspectResult,
  type InvitationListResult,
  type InvitationRejectResult,
  type InvitationResult,
} from './invitations.service.js';

@Controller()
export class InvitationController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post('qattahs/:qattahId/invitations')
  @UseGuards(JwtGuard)
  create(
    @Req() request: AuthenticatedRequest,
    @Param() params: InvitationCreateParamsDto,
    @Body() body: CreateInvitationDto,
  ): Promise<InvitationResult> {
    return this.invitations.create(
      request.user.userId,
      params.qattahId,
      body.email,
    );
  }

  @Post('qattahs/:qattahId/invitations/:invitationId/resend')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  resend(
    @Req() request: AuthenticatedRequest,
    @Param() params: InvitationResendParamsDto,
  ): Promise<InvitationResult> {
    return this.invitations.resend(
      request.user.userId,
      params.qattahId,
      params.invitationId,
    );
  }

  @Get('invitations/token/:token')
  inspect(@Param('token') token: string): Promise<InvitationInspectResult> {
    return this.invitations.inspect(token);
  }

  @Get('invitations')
  @UseGuards(JwtGuard)
  list(@Req() request: AuthenticatedRequest): Promise<InvitationListResult> {
    return this.invitations.list(request.user.userId);
  }

  @Post('invitations/:invitationId/accept')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  accept(
    @Req() request: AuthenticatedRequest,
    @Param() params: InvitationIdParamDto,
  ): Promise<InvitationAcceptResult> {
    return this.invitations.accept(request.user.userId, params.invitationId);
  }

  @Post('invitations/:invitationId/reject')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  reject(
    @Req() request: AuthenticatedRequest,
    @Param() params: InvitationIdParamDto,
  ): Promise<InvitationRejectResult> {
    return this.invitations.reject(request.user.userId, params.invitationId);
  }
}
