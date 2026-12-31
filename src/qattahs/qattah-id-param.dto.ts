import { IsUUID } from 'class-validator';

export class QattahIdParamDto {
  @IsUUID()
  qattahId!: string;
}
