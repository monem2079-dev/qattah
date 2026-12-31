import { IsIn, IsString, Matches } from 'class-validator';

export class PreviewExpenseDto {
  @IsString()
  @Matches(/^\d+\.\d{2}$/)
  amount!: string;

  @IsString()
  @IsIn(['equal'])
  splitType!: string;
}
