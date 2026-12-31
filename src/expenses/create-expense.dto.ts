import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateExpenseShareDto {
  @IsUUID()
  membershipId!: string;

  @IsString()
  @Matches(/^\d+\.\d{2}$/)
  amount!: string;
}

export class CreateExpenseDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  description!: string;

  @IsString()
  @Matches(/^\d+\.\d{2}$/)
  amount!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  expenseDate!: string;

  @IsString()
  @IsIn(['equal', 'manual'])
  splitType!: string;

  @IsOptional()
  @IsUUID()
  paidByMembershipId?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateExpenseShareDto)
  shares?: CreateExpenseShareDto[];
}
