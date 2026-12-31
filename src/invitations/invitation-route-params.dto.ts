import { IsUUID } from 'class-validator';

export class InvitationCreateParamsDto {
  @IsUUID()
  qattahId!: string;
}

export class InvitationResendParamsDto {
  @IsUUID()
  qattahId!: string;

  @IsUUID()
  invitationId!: string;
}

export class InvitationIdParamDto {
  @IsUUID()
  invitationId!: string;
}
