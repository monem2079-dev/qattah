import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { DomainError } from './domain-error.js';
import { mapDomainError } from './error-mapper.js';

@Catch(DomainError)
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: DomainError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const mapped = mapDomainError(exception);
    response.status(mapped.status).json(mapped.body);
  }
}
