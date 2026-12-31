import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request.js';
import { JwtGuard } from '../auth/jwt.guard.js';
import { CreateExpenseDto } from './create-expense.dto.js';
import { ExpenseIdParamDto } from './expense-id-param.dto.js';
import { ExpensePreviewParamsDto } from './expense-preview-params.dto.js';
import {
  ExpensesService,
  type ExpenseDetailResult,
  type ExpenseListResult,
  type PreviewExpenseResult,
} from './expenses.service.js';
import { PreviewExpenseDto } from './preview-expense.dto.js';

@Controller()
@UseGuards(JwtGuard)
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Post('qattahs/:qattahId/expenses/preview')
  @HttpCode(200)
  preview(
    @Req() request: AuthenticatedRequest,
    @Param() params: ExpensePreviewParamsDto,
    @Body() body: PreviewExpenseDto,
  ): Promise<PreviewExpenseResult> {
    return this.expenses.preview(
      request.user.userId,
      params.qattahId,
      body.amount,
      body.splitType,
    );
  }

  @Post('qattahs/:qattahId/expenses')
  create(
    @Req() request: AuthenticatedRequest,
    @Param() params: ExpensePreviewParamsDto,
    @Body() body: CreateExpenseDto,
  ): Promise<ExpenseDetailResult> {
    return this.expenses.create(request.user.userId, params.qattahId, body);
  }

  @Get('qattahs/:qattahId/expenses')
  list(
    @Req() request: AuthenticatedRequest,
    @Param() params: ExpensePreviewParamsDto,
  ): Promise<ExpenseListResult> {
    return this.expenses.list(request.user.userId, params.qattahId);
  }

  @Post('expenses/:expenseId/approve')
  @HttpCode(200)
  approve(
    @Req() request: AuthenticatedRequest,
    @Param() params: ExpenseIdParamDto,
  ): Promise<ExpenseDetailResult> {
    return this.expenses.vote(
      request.user.userId,
      params.expenseId,
      'approved',
    );
  }

  @Post('expenses/:expenseId/reject')
  @HttpCode(200)
  reject(
    @Req() request: AuthenticatedRequest,
    @Param() params: ExpenseIdParamDto,
  ): Promise<ExpenseDetailResult> {
    return this.expenses.vote(
      request.user.userId,
      params.expenseId,
      'rejected',
    );
  }

  @Patch('expenses/:expenseId')
  edit(
    @Req() request: AuthenticatedRequest,
    @Param() params: ExpenseIdParamDto,
    @Body() body: CreateExpenseDto,
  ): Promise<ExpenseDetailResult> {
    return this.expenses.edit(request.user.userId, params.expenseId, body);
  }

  @Get('expenses/:expenseId')
  getById(
    @Req() request: AuthenticatedRequest,
    @Param() params: ExpenseIdParamDto,
  ): Promise<ExpenseDetailResult> {
    return this.expenses.getById(request.user.userId, params.expenseId);
  }
}
