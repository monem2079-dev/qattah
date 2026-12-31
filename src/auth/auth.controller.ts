import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedRequest } from './authenticated-request.js';
import {
  AuthService,
  type CurrentUserResult,
  type ForgotPasswordResult,
  type LoginResult,
  type LogoutResult,
  type RegisterResult,
  type ResendVerificationResult,
  type ResetPasswordResult,
  type VerifyEmailResult,
} from './auth.service.js';
import { ForgotPasswordDto } from './forgot-password.dto.js';
import { JwtGuard } from './jwt.guard.js';
import { LoginDto } from './login.dto.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import { RegisterDto } from './register.dto.js';
import { ResendVerificationDto } from './resend-verification.dto.js';
import { ResetPasswordDto } from './reset-password.dto.js';
import { VerifyEmailDto } from './verify-email.dto.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @UseGuards(RateLimitGuard)
  register(@Body() body: RegisterDto): Promise<RegisterResult> {
    return this.auth.register(body.email, body.password);
  }

  @Post('verify-email')
  @HttpCode(200)
  verifyEmail(@Body() body: VerifyEmailDto): Promise<VerifyEmailResult> {
    return this.auth.verifyEmail(body.token);
  }

  @Post('resend-verification')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  resendVerification(
    @Body() body: ResendVerificationDto,
  ): Promise<ResendVerificationResult> {
    return this.auth.resendVerification(body.email);
  }

  @Post('login')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  login(@Body() body: LoginDto): Promise<LoginResult> {
    return this.auth.login(body.email, body.password);
  }

  @Get('me')
  @UseGuards(JwtGuard)
  me(@Req() request: AuthenticatedRequest): Promise<CurrentUserResult> {
    return this.auth.getCurrentUser(request.user.userId);
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  logout(): LogoutResult {
    return this.auth.logout();
  }

  @Post('forgot-password')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  forgotPassword(
    @Body() body: ForgotPasswordDto,
  ): Promise<ForgotPasswordResult> {
    return this.auth.forgotPassword(body.email);
  }

  @Post('reset-password')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  resetPassword(
    @Body() body: ResetPasswordDto,
  ): Promise<ResetPasswordResult> {
    return this.auth.resetPassword(body.token, body.password);
  }
}
