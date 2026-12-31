import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { DomainError } from '../common/domain-error.js';
import { requireJwtSecret } from '../require-jwt-secret.js';

export type JwtPayload = {
  sub?: string;
  email?: string;
};

export type AuthenticatedUser = {
  userId: string;
  email?: string;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: requireJwtSecret(configService),
    });
  }

  validate(payload: JwtPayload): AuthenticatedUser {
    if (!payload.sub) {
      throw new DomainError('UNAUTHORIZED');
    }

    return {
      userId: payload.sub,
      email: payload.email,
    };
  }
}
