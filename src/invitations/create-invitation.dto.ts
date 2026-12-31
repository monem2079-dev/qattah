import { IsEmail, MinLength } from 'class-validator';

export class CreateInvitationDto {
  @IsEmail()
  @MinLength(3)
  email!: string;
}
