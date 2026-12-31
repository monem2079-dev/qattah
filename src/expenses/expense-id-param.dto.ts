import { IsUUID } from 'class-validator';

export class ExpenseIdParamDto {
  @IsUUID()
  expenseId!: string;
}
