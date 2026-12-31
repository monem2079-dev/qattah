import { IsEmail, MinLength } from 'class-validator';

export class ForgotPasswordDto {
  @IsEmail()
  @MinLength(3)
  email!: string;
}
