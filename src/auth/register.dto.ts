import {
  IsEmail,
  IsString,
  Matches,
  MinLength,
  Validate,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'matchesProperty', async: false })
class MatchesPropertyConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const [relatedProperty] = args.constraints as [string];
    const relatedValue = (args.object as Record<string, unknown>)[
      relatedProperty
    ];
    return value === relatedValue;
  }
}

export class RegisterDto {
  @IsEmail()
  @MinLength(3)
  email!: string;

  @IsString()
  @MinLength(8)
  @Matches(/[A-Za-z]/)
  @Matches(/\d/)
  password!: string;

  @IsString()
  @Validate(MatchesPropertyConstraint, ['password'])
  passwordConfirmation!: string;
}
