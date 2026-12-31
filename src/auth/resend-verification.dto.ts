import { IsEmail, MinLength } from 'class-validator';

export class ResendVerificationDto {
  @IsEmail()
  @MinLength(3)
  email!: string;
}
