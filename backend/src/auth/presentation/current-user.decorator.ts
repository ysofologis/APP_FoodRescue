import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { JwtPayload } from '../application/ports/token-issuer.port';

/**
 * Extracts the verified JWT payload attached by JwtAuthGuard
 * (request.user). Must be used on routes guarded by JwtAuthGuard.
 *
 *   async create(@CurrentUser() user: JwtPayload) { ... }
 *
 * This is the only sanctioned way for controllers/use-cases to learn
 * who is acting: body-supplied actor ids are never trusted (Step 3).
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): JwtPayload | undefined => {
    const request = ctx
      .switchToHttp()
      .getRequest<Request & { user?: JwtPayload }>();
    return request.user;
  },
);
