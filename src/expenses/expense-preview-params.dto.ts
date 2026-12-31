import { IsUUID } from 'class-validator';

export class ExpensePreviewParamsDto {
  @IsUUID()
  qattahId!: string;
}
