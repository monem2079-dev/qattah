import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  @MinLength(3)
  email!: string;

  @IsString()
  @MinLength(1)
  password!: string;
}
